/**
 * @file signalHistory.ts
 * @description Remembers what the signals of a circuit read, and when, to draw them over time: every
 * Input, Output and clock, and the wires and currents that the user picked. Only changes are kept, so
 * a signal has its reading until the next sample. The clock stands still while the simulation is paused.
 */

import type { DigiEdge, DigiNode, Reading } from '../../types';
import { sameCircuitInputs } from '../circuitCompare';
import type { Pin } from '../wiring/pins';
import { isClock } from './clocks';
import { isSameReading, pinsOnWire, readPin, wireReader } from './readings';

/** A reading, or the size of a current. */
export type Measurement = Reading | { kind: 'current'; amps: number };

/** From `time` on, the signal read this. */
export interface Sample {
  /** Seconds that the simulation has run. */
  time: number;
  reading: Measurement;
}

/** Something that the user picked to record. */
export interface Watched {
  /** Not the id of a part, because those name the signals of Inputs, Outputs and clocks. */
  id: string;
  label: string;
  nodeId: string;
  /** The wire on a pin, with handle null for a junction; or the current through the part. */
  what: { handle: string | null } | 'current';
}

export interface Signal {
  /** Id of the Input, Output or clock, or of what was picked. */
  id: string;
  label: string;
  type: 'input' | 'output' | 'clock' | 'pin' | 'current';
  /** Oldest first. */
  samples: readonly Sample[];
}

export interface SignalHistory {
  /** Take the readings of a settled circuit. While paused, no signal goes on. */
  record: (nodes: DigiNode[], edges: DigiEdge[]) => void;
  /** Record these picks from now on instead of the earlier ones. A new one is read at once, also while paused. */
  watch: (picks: readonly Watched[]) => void;
  /** The picks. One goes when its part is deleted. The same array until something changes. */
  watched: () => readonly Watched[];
  /** All signals: those of the circuit in its order, then the picks. The same array until something changes. */
  signals: () => readonly Signal[];
  /** Seconds that the simulation has run: the right edge of the drawing. */
  elapsed: () => number;
  setRunning: (isRunning: boolean) => void;
  /** Start again at 0 with a first reading of everything, also while paused. The picks stay. */
  restart: () => void;
  /** Start again at 0 without signals and picks, for another circuit. */
  clear: () => void;
  /** Call back after every change. Returns the function that stops it. */
  subscribe: (onChange: () => void) => () => void;
}

/** Samples kept per signal when nothing else is asked for. */
export const MAX_SAMPLES = 500;
/** Picks that are recorded; any more are ignored. */
export const MAX_WATCHED = 16;
/** Differences up to these are rounding in the solver, not a change. */
const SAME_VOLTS = 1e-6;
const SAME_AMPS = 1e-9;

function isSameMeasurement(a: Measurement, b: Measurement): boolean {
  if (a.kind === 'current' || b.kind === 'current') {
    return a.kind === 'current' && b.kind === 'current' && Math.abs(a.amps - b.amps) < SAME_AMPS;
  }
  if (a.kind === 'voltage' && b.kind === 'voltage') return Math.abs(a.volts - b.volts) < SAME_VOLTS;
  return isSameReading(a, b);
}

/** A signal of the circuit or a pick, and how to read it. */
interface Source extends Omit<Signal, 'samples'> {
  read: () => Measurement;
}

const typeOf = (node: DigiNode): 'input' | 'output' | 'clock' | undefined =>
  node.type === 'input' || node.type === 'output' ? node.type : isClock(node) ? 'clock' : undefined;

const readCurrent = ({ data }: DigiNode): Measurement =>
  data.notSimulated || data.current === undefined ? { kind: 'unknown', why: 'notSimulated' } : { kind: 'current', amps: data.current };

/**
 * Make an empty history that is running.
 * @param maxSamples - Samples kept per signal; the oldest go first
 * @param clock - Milliseconds from any starting point
 * @returns The history
 */
export function createSignalHistory(maxSamples = MAX_SAMPLES, clock: () => number = () => performance.now()): SignalHistory {
  let signals: readonly Signal[] = [];
  let picks: readonly Watched[] = [];
  /** The circuit as it settled last, and whether that was recorded: not while paused. */
  let circuit: { nodes: DigiNode[]; edges: DigiEdge[]; isRecorded: boolean } | undefined;
  /** What is on the wire of each pick. It stays true until a wire changes. */
  let onWire = new Map<Watched, Omit<Pin, 'type'>[]>();
  /** Milliseconds run before the last start, and when that start was; undefined while paused. */
  let ranBefore = 0;
  let startedAt: number | undefined = clock();
  const listeners = new Set<() => void>();
  const elapsed = (): number => (ranBefore + (startedAt === undefined ? 0 : clock() - startedAt)) / 1000;
  const toZero = (): void => {
    ranBefore = 0;
    if (startedAt !== undefined) startedAt = clock();
  };
  const update = (nextSignals: readonly Signal[], nextPicks: readonly Watched[]): void => {
    const isSame = nextSignals.length === signals.length && nextSignals.every((signal, nth) => signal === signals[nth]);
    if (isSame && nextPicks === picks) return;
    if (!isSame) signals = nextSignals;
    picks = nextPicks;
    listeners.forEach((listener) => listener());
  };

  const sourcesIn = (nodes: DigiNode[], edges: DigiEdge[], wanted: readonly Watched[]): Source[] => {
    const own = nodes.flatMap((node): Source[] => {
      const type = typeOf(node);
      return type ? [{ id: node.id, type, label: node.data.label, read: () => readPin(node) }] : [];
    });
    const partOf = new Map(wanted.length > 0 ? nodes.map((node) => [node.id, node]) : []);
    const isWire = ({ what }: Watched): boolean => what !== 'current';
    const readWire = wanted.some(isWire) ? wireReader(nodes, edges) : undefined;
    const picked = wanted.flatMap((pick): Source[] => {
      const { id, label, nodeId, what } = pick;
      const node = partOf.get(nodeId);
      if (!node) return [];
      if (what === 'current') return [{ id, label, type: 'current', read: () => readCurrent(node) }];
      const pins = onWire.get(pick) ?? pinsOnWire(nodes, edges, { nodeId, handle: what.handle });
      onWire.set(pick, pins);
      return [{ id, label, type: 'pin', read: () => readWire!(pins) }];
    });
    return [...own, ...picked];
  };

  /** Continue the signals so far with a sample for each that reads something else. While paused, only for new ones. */
  const sample = (sources: Source[], isRunning: boolean, soFar: readonly Signal[] = signals): Signal[] => {
    const time = elapsed();
    const known = new Map(soFar.map((signal) => [signal.id, signal]));
    return sources.map(({ id, type, label, read }) => {
      const before = known.get(id);
      const samples = before?.samples ?? [];
      const last = samples[samples.length - 1];
      const reading = last && !isRunning ? last.reading : read();
      const isNew = !last || !isSameMeasurement(last.reading, reading);
      if (before && !isNew && before.label === label) return before;
      return { id, type, label, samples: isNew ? [...samples.slice(1 - maxSamples), { time, reading }] : samples };
    });
  };

  return {
    elapsed,
    signals: () => signals,
    watched: () => picks,
    record: (nodes, edges) => {
      const before = circuit;
      const isRunning = startedAt !== undefined;
      circuit = { nodes, edges, isRecorded: isRunning };
      if (before?.edges !== edges) onWire = new Map();
      if (!isRunning) return;
      // Dragging a part changes nothing to record.
      if (before?.isRecorded && sameCircuitInputs(before.nodes, nodes, before.edges, edges)) return;
      const isThere = new Set(picks.length > 0 ? nodes.map(({ id }) => id) : []);
      const kept = picks.every(({ nodeId }) => isThere.has(nodeId)) ? picks : picks.filter(({ nodeId }) => isThere.has(nodeId));
      update(sample(sourcesIn(nodes, edges, kept), true), kept);
    },
    watch: (wanted) => {
      const next = wanted.slice(0, MAX_WATCHED);
      onWire = new Map();
      // A pick that now stands for something else starts again.
      const isKept = ({ id }: Signal): boolean => {
        const [before, after] = [picks, next].map((list) => list.find((pick) => pick.id === id));
        return !before || !after || JSON.stringify([before.nodeId, before.what]) === JSON.stringify([after.nodeId, after.what]);
      };
      update(circuit ? sample(sourcesIn(circuit.nodes, circuit.edges, next), false, signals.filter(isKept)) : signals, next);
    },
    setRunning: (isRunning) => {
      if (isRunning === (startedAt !== undefined)) return;
      if (startedAt !== undefined) ranBefore += clock() - startedAt;
      startedAt = isRunning ? clock() : undefined;
    },
    restart: () => {
      toZero();
      update(circuit ? sample(sourcesIn(circuit.nodes, circuit.edges, picks), false, []) : [], picks);
    },
    clear: () => {
      toZero();
      circuit = undefined;
      update([], []);
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
}
