/**
 * @file useLogicSimulation.ts
 * @description Thin React hook over the simulation engine. All simulation
 * logic (digital gate evaluation and the analog MNA solver) lives in
 * src/logic/simulation/; this hook binds one isolated simulation session to
 * each mounted canvas so unrelated callers cannot wipe its state.
 */

import { useMemo } from 'react';
import { createSimulationSession } from '../logic/simulation';
import type { SimulateCircuit } from '../logic/simulation';

export type { SimulateCircuit } from '../logic/simulation';

/**
 * Hook that exposes a caller-scoped simulateCircuit function for a canvas.
 *
 * @returns The simulateCircuit function backed by this hook's own session
 */
export const useLogicSimulation = (): { simulateCircuit: SimulateCircuit } => {
  const simulateCircuit = useMemo<SimulateCircuit>(
    () => createSimulationSession(),
    []
  );

  return { simulateCircuit };
};
