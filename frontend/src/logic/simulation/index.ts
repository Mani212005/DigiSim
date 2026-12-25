/**
 * @file index.ts
 * @description Simulation engine entry point (all simulation logic
 * lives in src/logic/simulation/). simulate() partitions the canvas into
 * islands, keeps today's digital semantics for gate/IO islands, solves
 * transistor-first CMOS (NMOS/PMOS + supplies) with the switch-level solver
 * inside runSimulation, and solves fully-analog islands with the MNA DC
 * solver. Islands mixing gates with true analog parts simulate digitally and
 * flag the analog parts — bridging the two domains arrives with board pin
 * stubs (S3). Transistor/supply nodes never raise the mixed warning. The analog
 * solver sees the user's own elements opened up into their parts.
 */

import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { innerId, openAll } from '../library/elements';
import type { OpenedCircuit } from '../library/elements';
import { electricalCircuit, findNets } from '../wiring/nets';
import { terminalOf } from '../wiring/pins';
import { runSimulation } from './digital';
import { ANALOG_TYPES, partitionIslands } from './islands';
import { solveAnalogIsland } from './mna';

export { evaluateGate } from './evaluateGate';
export { runSimulation } from './digital';
export type { SimulateCircuit } from './digital';
export { ANALOG_TYPES, partitionIslands } from './islands';
export { solveAnalogIsland, terminalsOfNode } from './mna';
export { solveSwitchNets, normalizeTerminal } from './switchLevel';
export type { SwitchValue } from './switchLevel';

/** Parts that can be drawn but that no solver has a model for. */
const PARTS_WITHOUT_MODEL: ReadonlyMap<string, string> = new Map([
  ['capacitor', 'a capacitor'],
  ['inductor', 'an inductor'],
  ['bjtNpn', 'an NPN transistor'],
  ['bjtPnp', 'a PNP transistor'],
]);

const MIXED_ISLAND_WARNING =
  'Analog parts can’t drive gates yet — connect them via board pins (coming in S3)';

/** Readings that belong to one solve and are dropped before the next. */
const READINGS = ['current', 'voltageDrop', 'voltages', 'brightness', 'region', 'vth', 'simWarning', 'notSimulated'] as const;

/**
 * Whether two simulation results of the same part differ in anything on show.
 * @param a - Node data before
 * @param b - Node data after
 * @returns True when the canvas has to redraw the part
 */
export function readingsDiffer(a: NodeData, b: NodeData): boolean {
  return (
    a.value !== b.value ||
    a.memory !== b.memory ||
    READINGS.some((key) =>
      key === 'voltages' ? JSON.stringify(a.voltages) !== JSON.stringify(b.voltages) : a[key] !== b[key]
    )
  );
}

/** Switch-level CMOS nodes are digital, never mixed-warning analog parts. */
const SWITCH_DIGITAL_TYPES: ReadonlySet<string> = new Set([
  'nmos',
  'pmos',
  'subckt',
  'vsource',
  'vdd',
  'ground',
  'clockSource',
  'port',
]);

/**
 * Simulate the whole canvas: digital islands via topological gate evaluation,
 * analog islands (parts + boards) via the MNA DC solver.
 *
 * @param nodes - ReactFlow node array (read-only — returns a new array)
 * @param edges - ReactFlow edge array
 * @param timeSeconds - Sim clock; drives blink pins (defaults to 0)
 * @returns New node array with updated simulation outputs in data
 */
export function simulate(
  nodes: DigiNode[],
  edges: DigiEdge[],
  timeSeconds = 0
): DigiNode[] {
  // Digital pass first — identical semantics to the pre-S1 engine, so pure
  // gate circuits behave exactly as before (analog types evaluate to 0 there).
  const result = runSimulation(nodes, edges);

  const opened = openAll({ nodes, edges });
  const circuit = electricalCircuit(opened.nodes, opened.edges);

  // Drop the last solve's readings: only a part solved below gets new ones.
  for (const node of result) {
    if (ANALOG_TYPES.has(node.type ?? '') || ['hardware', 'customComponent', 'output'].includes(node.type ?? '')) {
      for (const key of READINGS) delete node.data[key];
    }
  }
  const byId = new Map(result.map((node) => [node.id, node]));
  /** Flag a part that has no answer, or the element it is inside of. */
  const flag = (id: string, warning: string): void => {
    const node = byId.get(opened.ownerOf.get(id) ?? id);
    if (node) Object.assign(node.data, { simWarning: warning, notSimulated: true });
  };
  /** Outputs behind such a part have no answer either. The warning on the part says why. */
  const flagOutputs = (parts: DigiNode[]): void => {
    for (const { id, type } of parts) {
      const output = type === 'output' ? byId.get(id) : undefined;
      if (output?.data.value === 'X') output.data.notSimulated = true;
    }
  };

  // An island needs an analog part to be solved or receive a mixed warning.
  const isAnalog = ({ type }: DigiNode): boolean => ANALOG_TYPES.has(type ?? '');
  const isUnmodelled = ({ type }: DigiNode): boolean => PARTS_WITHOUT_MODEL.has(type ?? '');
  const isBoard = ({ type }: DigiNode): boolean => type === 'hardware';
  if (!circuit.nodes.some((node) => isAnalog(node) || isUnmodelled(node) || isBoard(node))) return result;

  const voltages = new Map<string, Record<string, number>>();
  for (const island of partitionIslands(circuit.nodes, circuit.edges)) {
    const unmodelled = island.nodes.find(isUnmodelled);
    if (unmodelled) {
      const reason = `Not simulated: this circuit has ${PARTS_WITHOUT_MODEL.get(unmodelled.type ?? '')}, which DigiSim cannot simulate yet`;
      for (const node of island.nodes) if (isAnalog(node) || isUnmodelled(node)) flag(node.id, reason);
      flagOutputs(island.nodes);
    } else if (island.kind === 'analog') {
      solveAnalogIsland(island.nodes, island.edges, timeSeconds).forEach((outputs, nodeId) => {
        if (outputs.unsolved) return flag(nodeId, `Not simulated: ${outputs.unsolved}`);
        if (outputs.voltages) voltages.set(nodeId, outputs.voltages);
        const node = byId.get(nodeId);
        if (!node) {
          const owner = byId.get(opened.ownerOf.get(nodeId) ?? '');
          if (owner && outputs.simWarning) owner.data.simWarning = outputs.simWarning;
          return;
        }
        node.data.voltages = outputs.voltages;
        if (node.type === 'output') return;
        node.data.current = outputs.current;
        node.data.voltageDrop = outputs.voltageDrop;
        if (outputs.brightness !== undefined) node.data.brightness = outputs.brightness;
        if (outputs.simWarning) node.data.simWarning = outputs.simWarning;
        if (outputs.region) node.data.region = outputs.region;
        if (outputs.vth !== undefined) node.data.vth = outputs.vth;
        if (outputs.cdf) node.data.cdf = outputs.cdf;
      });
    } else if (island.mixed) {
      for (const node of island.nodes) {
        if (isAnalog(node) && !SWITCH_DIGITAL_TYPES.has(node.type ?? '')) flag(node.id, MIXED_ISLAND_WARNING);
      }
      flagOutputs(island.nodes);
    }
  }
  setPinVoltages(opened, voltages, byId);
  return result;
}

/**
 * Give elements the solved voltage on each of their pins, for the probe.
 * @param opened - The circuit with its elements opened up
 * @param voltages - Solved voltages per part and terminal
 * @param byId - Canvas parts to write to
 */
function setPinVoltages(opened: OpenedCircuit, voltages: Map<string, Record<string, number>>, byId: Map<string, DigiNode>): void {
  if (opened.ownerOf.size === 0 || voltages.size === 0) return;
  for (const { pins, junctions } of findNets(opened.nodes, opened.edges)) {
    const volts = pins.map(({ nodeId, handle }) => voltages.get(nodeId)?.[terminalOf(handle)]).find((v) => v !== undefined);
    if (volts === undefined) continue;
    for (const id of junctions) {
      const owner = opened.ownerOf.get(id);
      const element = owner === undefined ? undefined : byId.get(owner);
      if (element) element.data.voltages = { ...element.data.voltages, [id.slice(innerId(owner!, '').length)]: volts };
    }
  }
}
