/**
 * @file sweep.ts
 * @description Turns the voltage of one source or Input from low to high and measures something else at
 * every step: Vout against Vin of an inverter, or the current of a transistor against its gate voltage.
 * Every point is a solve of its own by the analog solver. Where it has no answer there is a gap, and
 * the reason for it.
 */

import type { AnalogOutputs, DigiEdge, DigiNode, ProjectState } from '../../types';
import { innerId, openAll } from '../library/elements';
import { highVolts } from '../wiring/highVolts';
import { electricalCircuit } from '../wiring/nets';
import { terminalOf } from '../wiring/pins';
import { isSupply } from '../wiring/supplies';
import { solveAnalogIsland, undrivenGates } from './analogSolve';
import { isClock } from './clocks';
import { ANALOG_TYPES, partitionIslands } from './islands';
import { pinsOnWire } from './readings';
import type { Watched } from './signalHistory';

/** What to turn, and what to measure. */
export interface SweepRequest {
  /** Id of a voltage source or an Input. */
  sourceId: string;
  /** The wire on a pin, or the current through a part, as for the signal history. */
  measure: Pick<Watched, 'nodeId' | 'what'>;
  /** Volts to start and end at. Without them, sweepRange() decides. */
  from?: number;
  to?: number;
}

export interface SweepPoint {
  volts: number;
  /** Volts or amps, or null where there is no value. */
  value: number | null;
}

/** A stretch without values. */
export interface SweepGap {
  from: number;
  to: number;
  /** One sentence to show. */
  reason: string;
}

export type SweepResult =
  | { kind: 'curve'; unit: 'V' | 'A'; points: SweepPoint[]; gaps: SweepGap[] }
  /** This circuit cannot be swept at all, and a sentence that says why. */
  | { kind: 'refused'; reason: string };

/** Points on a curve, both ends included. */
export const SWEEP_POINTS = 201;
/** Parts in one circuit up to which a sweep takes no noticeable time. */
const MAX_PARTS = 60;

const refused = (reason: string): SweepResult => ({ kind: 'refused', reason });
const isLogicDriver = (node: DigiNode): boolean => node.type === 'input' || isClock(node);

const canSweep = ({ type }: DigiNode): boolean => type === 'vsource' || type === 'input';

/** The sources and Inputs whose voltage can be turned, in the order of the canvas. */
export const sweepSources = (nodes: DigiNode[]): DigiNode[] => nodes.filter(canSweep);

/**
 * Suggest where a sweep starts and ends: from 0 to the supply of the circuit.
 * @param nodes - Canvas parts
 * @param sourceId - What is turned
 * @returns Volts
 */
export function sweepRange(nodes: DigiNode[], sourceId: string): { from: number; to: number } {
  const source = nodes.find(({ id }) => id === sourceId);
  return { from: 0, to: highVolts(source?.type === 'vsource' ? nodes.filter((node) => node !== source) : nodes) };
}

/**
 * Put Inputs and clocks in volts: each becomes a source against ground, at the level it has now.
 * @param nodes - Parts of one circuit
 * @param edges - Its wires
 * @param high - Volts of a logic 1
 * @returns The same circuit for the analog solver
 */
function inVolts(nodes: DigiNode[], edges: DigiEdge[], high: number): ProjectState {
  const drivers = new Set(nodes.filter(isLogicDriver).map(({ id }) => id));
  if (drivers.size === 0) return { nodes, edges };
  const ground: DigiNode = { id: 'sweep:ground', type: 'ground', position: { x: 0, y: 0 }, data: { label: '' } };
  const toGround = (id: string): DigiEdge => ({ id: `sweep:${id}`, source: id, sourceHandle: 's:neg', target: ground.id, targetHandle: 't:gnd' });
  // Without a ground symbol, the first battery's negative side is ground, as it is for logic levels.
  const battery = nodes.some((node) => node.type === 'ground' || isSupply(node)) ? undefined : nodes.find(({ type }) => type === 'vsource');
  return {
    nodes: [
      ...nodes.map((node) =>
        drivers.has(node.id) ? { ...node, type: 'vsource', data: { ...node.data, param: node.data.value === 1 ? high : 0 } } : node
      ),
      ground,
    ],
    edges: [
      ...edges.map((edge) => ({
        ...edge,
        ...(drivers.has(edge.source) && { sourceHandle: 's:pos' }),
        ...(drivers.has(edge.target) && { targetHandle: 't:pos' }),
      })),
      ...[...Array.from(drivers), ...(battery ? [battery.id] : [])].map(toGround),
    ],
  };
}

/** What to do about gates that nothing drives. */
function connectGates(undriven: DigiNode[]): string {
  if (undriven.length === 1) return `Nothing drives the gate of ${undriven[0].data.label}. Connect an Input to it to get a curve.`;
  return `Nothing drives the ${undriven.length === 2 ? 'two' : undriven.length} gates. Connect an Input to them to get a curve.`;
}

/** Put points without a value together, as long as they have the same reason. */
function gapsIn(points: SweepPoint[], reasons: (string | undefined)[]): SweepGap[] {
  const gaps: SweepGap[] = [];
  points.forEach(({ volts }, nth) => {
    const reason = reasons[nth];
    if (reason === undefined) return;
    const last = gaps[gaps.length - 1];
    if (last && reasons[nth - 1] === reason) last.to = volts;
    else gaps.push({ from: volts, to: volts, reason });
  });
  return gaps.map((gap) => ({
    ...gap,
    reason: `No value ${gap.from === gap.to ? `at ${gap.from.toFixed(2)} V` : `from ${gap.from.toFixed(2)} V to ${gap.to.toFixed(2)} V`}: ${gap.reason}.`,
  }));
}

/**
 * Sweep a source. The circuit that is passed in stays as it is.
 * @param circuit - Circuit on the canvas
 * @param request - What to turn and what to measure
 * @returns The curve, or why there is none
 */
export function sweep(circuit: ProjectState, { sourceId, measure, ...range }: SweepRequest): SweepResult {
  const source = circuit.nodes.find(({ id }) => id === sourceId);
  if (!source || !canSweep(source)) return refused('Choose a voltage source or an Input to turn.');
  const { nodeId, what } = measure;
  if (!circuit.nodes.some(({ id }) => id === nodeId)) return refused('What was measured is no longer there.');

  const opened = openAll(circuit);
  const electrical = electricalCircuit(opened.nodes, opened.edges);
  const island = partitionIslands(electrical.nodes, electrical.edges).find(({ nodes }) => nodes.some(({ id }) => id === sourceId))!;
  const inIsland = new Map(island.nodes.map((node) => [node.id, node]));

  /** The ends that a value can be taken from. */
  let pins = [{ nodeId, handle: null as string | null }];
  if (what !== 'current') {
    const isOpened = !opened.nodes.some(({ id }) => id === nodeId);
    pins = pinsOnWire(opened.nodes, opened.edges, isOpened ? { nodeId: innerId(nodeId, terminalOf(what.handle)), handle: null } : { nodeId, handle: what.handle });
  }
  pins = pins.filter((pin) => inIsland.has(pin.nodeId));
  if (pins.length === 0) return refused('What is measured is not connected to what is turned.');

  const other = island.nodes.find((node) => !ANALOG_TYPES.has(node.type ?? '') && !isLogicDriver(node) && node.type !== 'output' && node.type !== 'hardware');
  if (other) return refused(`${other.data.label} is in this circuit, and only transistors, resistors, LEDs, switches and sources can be swept.`);
  if (island.nodes.length > MAX_PARTS) return refused(`This circuit has more than ${MAX_PARTS} parts, which is too many to sweep.`);

  const volts = inVolts(island.nodes, island.edges, highVolts(circuit.nodes));
  const { from, to } = { ...sweepRange(circuit.nodes, sourceId), ...range };
  const ends = pins.map((pin) => {
    const { type } = inIsland.get(pin.nodeId)!;
    return { id: pin.nodeId, terminal: type === 'output' ? 'a' : isLogicDriver({ type } as DigiNode) ? 'pos' : terminalOf(pin.handle) };
  });
  /** The value on one end, or undefined when nothing holds it. */
  const take = (outputs: Map<string, AnalogOutputs>): number | undefined =>
    what === 'current'
      ? outputs.get(nodeId)?.current
      : ends.map(({ id, terminal }) => outputs.get(id)?.voltages?.[terminal]).find((value) => value !== undefined);
  /** Whether the value depends on a transistor whose gate is open. */
  const isUnsure = (outputs: Map<string, AnalogOutputs>): boolean =>
    what === 'current'
      ? outputs.get(nodeId)?.unsure?.includes('current') ?? false
      : ends.some(({ id, terminal }) => outputs.get(id)?.unsure?.includes(terminal));
  const undriven = undrivenGates(volts.nodes, volts.edges);

  const points: SweepPoint[] = [];
  const reasons: (string | undefined)[] = [];
  const nearby = {};
  for (let nth = 0; nth < SWEEP_POINTS; nth++) {
    const at = from + ((to - from) * nth) / (SWEEP_POINTS - 1);
    const nodes = volts.nodes.map((node) => (node.id === sourceId ? { ...node, data: { ...node.data, param: at } } : node));
    const outputs = solveAnalogIsland(nodes, volts.edges, 0, nearby);
    const unsolved = outputs.get(sourceId)?.unsolved;
    const value = unsolved ? undefined : take(outputs);
    points.push({ volts: at, value: value ?? null });
    if (undriven.length > 0 && isUnsure(outputs)) return refused(connectGates(undriven));
    const undecided = isUnsure(outputs) ? Array.from(outputs.values()).find((output) => output.undecided)?.undecided : undefined;
    reasons.push(unsolved ?? (value === undefined ? undecided ?? 'nothing holds the wire there, because every transistor or switch on it is off' : undefined));
  }
  return { kind: 'curve', unit: what === 'current' ? 'A' : 'V', points, gaps: gapsIn(points, reasons) };
}
