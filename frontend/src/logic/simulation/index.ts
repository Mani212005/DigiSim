/**
 * @file index.ts
 * @description Simulation engine entry point (all simulation logic
 * lives in src/logic/simulation/). simulate() partitions the canvas into
 * islands, keeps today's digital semantics for gate/IO islands, solves
 * transistor-first CMOS (NMOS/PMOS + supplies) with the switch-level solver
 * inside runSimulation, and solves fully-analog islands with the MNA DC
 * solver. Islands mixing gates with true analog parts simulate digitally and
 * flag the analog parts — bridging the two domains arrives with board pin
 * stubs (S3). Transistor/supply nodes never raise the mixed warning.
 */

import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { electricalEdges } from '../wiring/nets';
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

  // Drop the last solve's readings: only a part solved below gets new ones.
  let hasAnalogParts = false;
  let hasUnmodelledParts = false;
  for (const node of result) {
    const isAnalog = ANALOG_TYPES.has(node.type ?? '');
    if (isAnalog) hasAnalogParts = true;
    if (isAnalog || node.type === 'hardware') {
      for (const key of READINGS) delete node.data[key];
    }
    if (PARTS_WITHOUT_MODEL.has(node.type ?? '')) hasUnmodelledParts = true;
  }

  // An island needs an analog part to be solved or receive a mixed warning.
  if (!hasAnalogParts && !hasUnmodelledParts) return result;

  const byId = new Map(result.map((node) => [node.id, node]));
  for (const island of partitionIslands(nodes, electricalEdges(nodes, edges))) {
    const unmodelled = island.nodes.find(({ type }) => PARTS_WITHOUT_MODEL.has(type ?? ''));
    if (unmodelled) {
      const reason = `Not simulated: this circuit has ${PARTS_WITHOUT_MODEL.get(unmodelled.type ?? '')}, which DigiSim cannot simulate yet`;
      for (const { id, type } of island.nodes) {
        const node = byId.get(id);
        if (!node || !(ANALOG_TYPES.has(type ?? '') || PARTS_WITHOUT_MODEL.has(type ?? ''))) continue;
        node.data.simWarning = reason;
        node.data.notSimulated = true;
      }
    } else if (island.kind === 'analog') {
      const solved = solveAnalogIsland(island.nodes, island.edges, timeSeconds);
      solved.forEach((outputs, nodeId) => {
        const node = byId.get(nodeId);
        if (!node) return;
        if (outputs.unsolved) {
          node.data.simWarning = `Not simulated: ${outputs.unsolved}`;
          node.data.notSimulated = true;
          return;
        }
        node.data.current = outputs.current;
        node.data.voltageDrop = outputs.voltageDrop;
        node.data.voltages = outputs.voltages;
        if (outputs.brightness !== undefined) node.data.brightness = outputs.brightness;
        if (outputs.simWarning) node.data.simWarning = outputs.simWarning;
        if (outputs.region) node.data.region = outputs.region;
        if (outputs.vth !== undefined) node.data.vth = outputs.vth;
        if (outputs.cdf) node.data.cdf = outputs.cdf;
      });
    } else if (island.mixed) {
      for (const islandNode of island.nodes) {
        const t = islandNode.type ?? '';
        if (ANALOG_TYPES.has(t) && !SWITCH_DIGITAL_TYPES.has(t)) {
          const node = byId.get(islandNode.id);
          if (node) {
            node.data.simWarning = MIXED_ISLAND_WARNING;
            node.data.notSimulated = true;
          }
        }
      }
    }
  }
  return result;
}
