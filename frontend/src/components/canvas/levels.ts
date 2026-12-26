/**
 * @file levels.ts
 * @description What every wire and every wired pin carries, for their colour on the canvas.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { wireReader } from '../../logic/simulation/readings';
import { findNets } from '../../logic/wiring/nets';
import type { Net } from '../../logic/wiring/nets';
import { terminalOf } from '../../logic/wiring/pins';
import type { Pin } from '../../logic/wiring/pins';

/**
 * 'voltage' is a solved voltage that is neither the supply nor ground. 'conflict' has no single
 * answer, and 'open' is not driven or not simulated. 'undriven' is open too, but a transistor has its
 * gate there, so that the circuit has no answer until something drives it.
 */
export type Level = 'high' | 'low' | 'voltage' | 'conflict' | 'open' | 'undriven';

export interface CircuitLevels {
  /** By id of the wire. */
  wires: ReadonlyMap<string, Level>;
  /** By pinKey. A pin without a wire is not in here. The pin of a dot is called 'dot'. */
  pins: ReadonlyMap<string, Level>;
  /** Ids of the wires in a net of nothing but logic parts, where a 1 is not a matter of amperes. */
  logicWires: ReadonlySet<string>;
}

export const NO_LEVELS: CircuitLevels = { wires: new Map(), pins: new Map(), logicWires: new Set() };

export const pinKey = (nodeId: string, terminal: string): string => `${nodeId}/${terminal}`;

/** Share of the highest voltage within which a voltage counts as the supply or as ground. */
const CLOSE = 0.05;

const LOGIC_TYPES: ReadonlySet<string> = new Set(['input', 'output', 'clock', 'clockSource', 'customComponent']);
const isLogicPart = ({ type = '', data }: DigiNode): boolean => type.endsWith('Gate') || (LOGIC_TYPES.has(type) && !data.voltages);

const isGate = ({ handle }: Pin): boolean => terminalOf(handle) === 'g';

/**
 * Work out what the wires carry.
 * @param nodes - Canvas nodes with their simulation results
 * @param edges - Wires of the circuit
 * @returns Levels of the wires and of the pins on them
 */
export function circuitLevels(nodes: DigiNode[], edges: DigiEdge[]): CircuitLevels {
  const highest = Math.max(0, ...nodes.flatMap(({ data }) => Object.values(data.voltages ?? {})));

  /** The solver warns about a transistor only where its open gate matters. */
  const warned = new Set(nodes.filter(({ data }) => data.simWarning).map(({ id }) => id));
  const readWire = wireReader(nodes, edges);
  const levelOf = ({ pins, junctions }: Net): Level => {
    const reading = readWire([...pins, ...junctions.map((nodeId) => ({ nodeId, handle: null }))]);
    if (reading.kind === 'level') return reading.level === 1 ? 'high' : 'low';
    if (reading.kind === 'unknown') {
      if (reading.why === 'undefined') return 'conflict';
      return reading.why === 'floating' && pins.some((pin) => isGate(pin) && warned.has(pin.nodeId)) ? 'undriven' : 'open';
    }
    if (reading.volts <= highest * CLOSE) return 'low';
    return reading.volts >= highest * (1 - CLOSE) ? 'high' : 'voltage';
  };

  const wires = new Map<string, Level>();
  const pins = new Map<string, Level>();
  const logicWires = new Set<string>();
  const logicParts = new Set(nodes.filter(isLogicPart).map(({ id }) => id));
  for (const net of findNets(nodes, edges)) {
    const level = levelOf(net);
    net.edges.forEach(({ id }) => wires.set(id, level));
    if (net.pins.every(({ nodeId }) => logicParts.has(nodeId))) net.edges.forEach(({ id }) => logicWires.add(id));
    net.pins.forEach(({ nodeId, handle }) => pins.set(pinKey(nodeId, terminalOf(handle)), level));
    net.junctions.forEach((id) => pins.set(pinKey(id, 'dot'), level));
  }
  return { wires, pins, logicWires };
}
