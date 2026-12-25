/**
 * @file levels.ts
 * @description What every wire and every wired pin carries, for their colour on the canvas.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { wireReader } from '../../logic/simulation/readings';
import { findNets } from '../../logic/wiring/nets';
import type { Net } from '../../logic/wiring/nets';
import { terminalOf } from '../../logic/wiring/pins';

/**
 * 'voltage' is a solved voltage that is neither the supply nor ground. 'conflict' has no single
 * answer, and 'open' is not driven or not simulated.
 */
export type Level = 'high' | 'low' | 'voltage' | 'conflict' | 'open';

export interface CircuitLevels {
  /** By id of the wire. */
  wires: ReadonlyMap<string, Level>;
  /** By pinKey. A pin without a wire is not in here. The pin of a dot is called 'dot'. */
  pins: ReadonlyMap<string, Level>;
}

export const NO_LEVELS: CircuitLevels = { wires: new Map(), pins: new Map() };

export const pinKey = (nodeId: string, terminal: string): string => `${nodeId}/${terminal}`;

/** Share of the highest voltage within which a voltage counts as the supply or as ground. */
const CLOSE = 0.05;
/**
 * Work out what the wires carry.
 * @param nodes - Canvas nodes with their simulation results
 * @param edges - Wires of the circuit
 * @returns Levels of the wires and of the pins on them
 */
export function circuitLevels(nodes: DigiNode[], edges: DigiEdge[]): CircuitLevels {
  const highest = Math.max(0, ...nodes.flatMap(({ data }) => Object.values(data.voltages ?? {})));

  const readWire = wireReader(nodes, edges);
  const levelOf = ({ pins, junctions }: Net): Level => {
    const reading = readWire([...pins, ...junctions.map((nodeId) => ({ nodeId, handle: null }))]);
    if (reading.kind === 'level') return reading.level === 1 ? 'high' : 'low';
    if (reading.kind === 'unknown') return reading.why === 'undefined' ? 'conflict' : 'open';
    if (reading.volts <= highest * CLOSE) return 'low';
    return reading.volts >= highest * (1 - CLOSE) ? 'high' : 'voltage';
  };

  const wires = new Map<string, Level>();
  const pins = new Map<string, Level>();
  for (const net of findNets(nodes, edges)) {
    const level = levelOf(net);
    net.edges.forEach(({ id }) => wires.set(id, level));
    net.pins.forEach(({ nodeId, handle }) => pins.set(pinKey(nodeId, terminalOf(handle)), level));
    net.junctions.forEach((id) => pins.set(pinKey(id, 'dot'), level));
  }
  return { wires, pins };
}
