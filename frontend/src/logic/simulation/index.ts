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

import type { DigiEdge, DigiNode } from '../../types';
import { runSimulation } from './digital';
import { ANALOG_TYPES, partitionIslands } from './islands';
import { solveAnalogIsland } from './mna';

export { evaluateGate } from './evaluateGate';
export { runSimulation } from './digital';
export type { SimulateCircuit } from './digital';
export { ANALOG_TYPES, partitionIslands } from './islands';
export { solveAnalogIsland } from './mna';
export { solveSwitchNets, normalizeTerminal } from './switchLevel';
export type { SwitchValue } from './switchLevel';

const MIXED_ISLAND_WARNING =
  'Analog parts can’t drive gates yet — connect them via board pins (coming in S3)';

/** Switch-level CMOS nodes are digital, never mixed-warning analog parts. */
const SWITCH_DIGITAL_TYPES: ReadonlySet<string> = new Set([
  'nmos',
  'pmos',
  'subckt',
  'vsource',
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

  // Reset analog outputs so parts unplugged from a source read zero again.
  let hasAnalogParts = false;
  for (const node of result) {
    const isAnalog = ANALOG_TYPES.has(node.type ?? '');
    if (isAnalog) hasAnalogParts = true;
    if (isAnalog || node.type === 'hardware') {
      node.data.current = 0;
      node.data.voltageDrop = 0;
      if (node.type === 'led') node.data.brightness = 0;
      delete node.data.simWarning;
    }
  }

  // An island needs an analog part to be solved or receive a mixed warning.
  if (!hasAnalogParts) return result;

  const byId = new Map(result.map((node) => [node.id, node]));
  for (const island of partitionIslands(nodes, edges)) {
    if (island.kind === 'analog') {
      const solved = solveAnalogIsland(island.nodes, island.edges, timeSeconds);
      solved.forEach((outputs, nodeId) => {
        const node = byId.get(nodeId);
        if (!node) return;
        node.data.current = outputs.current;
        node.data.voltageDrop = outputs.voltageDrop;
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
          if (node) node.data.simWarning = MIXED_ISLAND_WARNING;
        }
      }
    }
  }
  return result;
}
