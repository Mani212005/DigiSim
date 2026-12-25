/**
 * @file signalHistory.ts
 * @description Remembers what every Input and Output read, and when, to draw signals over time. Only
 * changes are kept, so a signal has its reading until the next sample. The clock stands still while
 * the simulation is paused.
 */

import type { DigiNode, Reading } from '../../types';
import { isSameReading, readPin } from './readings';

/** From `time` on, the signal read this. */
export interface Sample {
  /** Seconds that the simulation has run. */
  time: number;
  reading: Reading;
}

export interface Signal {
  /** Id of the Input or Output. */
  id: string;
  label: string;
  type: 'input' | 'output';
  /** Oldest first. */
  samples: readonly Sample[];
}

export interface SignalHistory {
  /** Take the readings of a settled circuit. Ignored while paused. */
  record: (nodes: DigiNode[]) => void;
  /** All signals, in the order of the circuit. The same array until something changes. */
  signals: () => readonly Signal[];
  /** Seconds that the simulation has run: the right edge of the drawing. */
  elapsed: () => number;
  setRunning: (isRunning: boolean) => void;
  /** Start again at 0 without signals, for another circuit. */
  clear: () => void;
  /** Call back after every change. Returns the function that stops it. */
  subscribe: (onChange: () => void) => () => void;
}

/** Samples kept per signal when nothing else is asked for. */
export const MAX_SAMPLES = 500;

/**
 * Make an empty history that is running.
 * @param maxSamples - Samples kept per signal; the oldest go first
 * @param clock - Milliseconds from any starting point
 * @returns The history
 */
export function createSignalHistory(maxSamples = MAX_SAMPLES, clock: () => number = () => performance.now()): SignalHistory {
  let signals: readonly Signal[] = [];
  /** Milliseconds run before the last start, and when that start was; undefined while paused. */
  let ranBefore = 0;
  let startedAt: number | undefined = clock();
  const listeners = new Set<() => void>();
  const elapsed = (): number => (ranBefore + (startedAt === undefined ? 0 : clock() - startedAt)) / 1000;
  const update = (next: readonly Signal[]): void => {
    signals = next;
    listeners.forEach((listener) => listener());
  };

  return {
    elapsed,
    signals: () => signals,
    record: (nodes) => {
      if (startedAt === undefined) return;
      const time = elapsed();
      const known = new Map(signals.map((signal) => [signal.id, signal]));
      const next = nodes.flatMap((node): Signal[] => {
        const { id, type, data } = node;
        if (type !== 'input' && type !== 'output') return [];
        const reading = readPin(node);
        const before = known.get(id);
        const samples = before?.samples ?? [];
        const last = samples[samples.length - 1];
        const isNew = !last || !isSameReading(last.reading, reading);
        if (before && !isNew && before.label === data.label) return [before];
        return [{ id, type, label: data.label, samples: isNew ? [...samples.slice(1 - maxSamples), { time, reading }] : samples }];
      });
      if (next.length !== signals.length || next.some((signal, nth) => signal !== signals[nth])) update(next);
    },
    setRunning: (isRunning) => {
      if (isRunning === (startedAt !== undefined)) return;
      if (startedAt !== undefined) ranBefore += clock() - startedAt;
      startedAt = isRunning ? clock() : undefined;
    },
    clear: () => {
      ranBefore = 0;
      if (startedAt !== undefined) startedAt = clock();
      update([]);
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
}
