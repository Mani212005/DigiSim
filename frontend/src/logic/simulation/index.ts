/**
 * @file index.ts
 * @description Simulation engine entry point (all simulation logic lives in
 * src/logic/simulation/). Exports stateless simulate() for one-shot callers,
 * createSimulationSession() for callers that keep their own incremental solver
 * state (such as the main canvas), and readingsDiffer() for UI change checks.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { fullSimulateWithStatus } from './fullSolve';

export { evaluateGate } from './evaluateGate';
export { runSimulation } from './digital';
export type { SimulateCircuit } from './digital';
export { ANALOG_TYPES, partitionIslands } from './islands';
export { solveAnalogIsland, terminalsOfNode } from './mna';
export { solveSwitchNets, normalizeTerminal } from './switchLevel';
export type { SwitchValue } from './switchLevel';
export { readingsDiffer } from './fullSolve';
export { createSimulationSession } from './incremental';

/**
 * Stateless whole-canvas simulation: digital islands via relaxation gate evaluation
 * (at t=0) and analog islands (parts + boards) via the MNA DC solver. Keeps no
 * module-wide state so independent callers cannot interfere with one another.
 *
 * @param nodes - ReactFlow node array (read-only - returns same or new array)
 * @param edges - ReactFlow edge array
 * @param timeSeconds - Sim clock; drives analog blinking pins (defaults to 0)
 * @returns Node array with updated simulation outputs in data
 */
export function simulate(
  nodes: DigiNode[],
  edges: DigiEdge[],
  timeSeconds = 0
): DigiNode[] {
  return fullSimulateWithStatus(nodes, edges, timeSeconds).nodes;
}
