/**
 * @file levels.ts
 * @description What every wire and every wired pin carries, for their colour on the canvas.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { readPin } from '../../logic/simulation/readings';
import { normalizeTerminal, solveSwitchNets } from '../../logic/simulation/switchLevel';
import type { SwitchValue } from '../../logic/simulation/switchLevel';
import { electricalCircuit, findNets } from '../../logic/wiring/nets';
import type { Net } from '../../logic/wiring/nets';
import { isJunction, pinRole, terminalOf } from '../../logic/wiring/pins';
import type { Pin } from '../../logic/wiring/pins';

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
/** Parts that put a level on their pins, in circuits that are solved as logic. */
const DRIVERS: ReadonlySet<string> = new Set(['input', 'clock', 'clockSource', 'vsource', 'vdd', 'ground', 'customComponent']);

const isDriver = (node: DigiNode, pin: Pin): boolean =>
  (DRIVERS.has(node.type ?? '') || node.type?.endsWith('Gate') === true) && pinRole(node, pin) !== 'in';

const ofValue = (value: unknown): Level => (value === 1 ? 'high' : value === 0 ? 'low' : value === 'X' ? 'conflict' : 'open');

/**
 * Work out what the wires carry.
 * @param nodes - Canvas nodes with their simulation results
 * @param edges - Wires of the circuit
 * @returns Levels of the wires and of the pins on them
 */
export function circuitLevels(nodes: DigiNode[], edges: DigiEdge[]): CircuitLevels {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const highest = Math.max(0, ...nodes.flatMap(({ data }) => Object.values(data.voltages ?? {})));

  // Only wires between transistors have no part on them that knows their level.
  let switchNets: Map<string, SwitchValue> | undefined;
  const askTransistors = ({ nodeId, handle }: Pin): unknown => {
    if (!switchNets) {
      const circuit = electricalCircuit(nodes, edges);
      switchNets = solveSwitchNets(circuit.nodes, circuit.edges, byId);
    }
    return switchNets.get(`${nodeId}/${normalizeTerminal(handle)}`);
  };

  const levelOf = ({ pins, junctions }: Net): Level => {
    const parts = pins.map((pin) => ({ pin, node: byId.get(pin.nodeId)! }));
    for (const { pin, node } of parts) {
      const reading = node.data.voltages && readPin(node, pin.handle);
      if (reading?.kind !== 'voltage') continue;
      if (reading.volts <= highest * CLOSE) return 'low';
      return reading.volts >= highest * (1 - CLOSE) ? 'high' : 'voltage';
    }
    // A dot and an Output show the level of their wire.
    const reader = parts.map(({ node }) => node).find(({ type }) => type === 'output') ?? junctions.map((id) => byId.get(id)!)[0];
    if (reader?.data.notSimulated) return 'open';
    if (reader && (isJunction(reader) ? reader.data.value !== undefined : true)) return ofValue(reader.data.value);

    const driven = parts
      .filter(({ node, pin }) => isDriver(node, pin))
      .map(({ node, pin }): Level => {
        // The other end of a clock is its ground.
        if (node.type === 'clockSource' && terminalOf(pin.handle) === 'gnd') return 'low';
        const reading = readPin(node, pin.handle);
        if (reading.kind === 'level') return reading.level === 1 ? 'high' : 'low';
        return reading.kind === 'unknown' && reading.why === 'undefined' ? 'conflict' : 'open';
      })
      .filter((level) => level !== 'open');
    if (driven.length > 0) return driven.every((level) => level === driven[0]) ? driven[0] : 'conflict';
    const transistor = parts.find(({ node }) => node.type === 'nmos' || node.type === 'pmos');
    return transistor ? ofValue(askTransistors(transistor.pin)) : 'open';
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
