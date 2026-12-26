/**
 * @file index.ts
 * @description The simulation engine. simulate() solves a circuit once. A session from
 * createSimulationSession() remembers its last solve, and computes again only what changed since.
 * Both give the same results.
 */

export { evaluateGate } from './evaluateGate';
export { runSimulation } from './digital';
export type { SimulateCircuit } from './digital';
export { ANALOG_TYPES, partitionIslands } from './islands';
export { solveAnalogIsland } from './analogSolve';
export { terminalsOfNode } from './mna';
export { solveSwitchNets, normalizeTerminal } from './switchLevel';
export type { SwitchValue } from './switchLevel';
export { readingsDiffer, simulate } from './fullSolve';
export { createSimulationSession } from './incremental';
