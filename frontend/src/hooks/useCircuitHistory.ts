/**
 * @file useCircuitHistory.ts
 * @description Undo and redo for the canvas. The circuit is remembered before each edit; what the
 * simulation changes is not an edit.
 */

import { useCallback, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { ProjectState } from '../types';

const MAX_STEPS = 50;

export interface CircuitHistory {
  /**
   * Remember the circuit as it is now, just before changing it. Changes in a row with the same
   * `group`, such as typing one value, are one step.
   */
  checkpoint: (before?: ProjectState, group?: string) => void;
  undo: () => void;
  redo: () => void;
  /** Forget everything, for a different circuit. */
  reset: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * Keep the steps back and forward for one canvas.
 * @param current - The circuit on the canvas
 * @param show - Puts a remembered circuit back
 * @returns The history and its actions
 */
export function useCircuitHistory(
  current: MutableRefObject<ProjectState>,
  show: (circuit: ProjectState) => void
): CircuitHistory {
  const past = useRef<ProjectState[]>([]);
  const future = useRef<ProjectState[]>([]);
  const lastGroup = useRef<string | undefined>(undefined);
  const [steps, setSteps] = useState({ canUndo: false, canRedo: false });
  const report = useCallback(
    () => setSteps({ canUndo: past.current.length > 0, canRedo: future.current.length > 0 }),
    []
  );

  const checkpoint = useCallback(
    (before: ProjectState = current.current, group?: string) => {
      const isSameStep = group !== undefined && group === lastGroup.current;
      lastGroup.current = group;
      if (isSameStep) return;
      past.current = [...past.current.slice(1 - MAX_STEPS), before];
      future.current = [];
      report();
    },
    [current, report]
  );

  /** Move one step from one pile to the other. */
  const step = useCallback(
    (from: MutableRefObject<ProjectState[]>, to: MutableRefObject<ProjectState[]>) => {
      const circuit = from.current.pop();
      if (!circuit) return;
      to.current.push(current.current);
      lastGroup.current = undefined;
      show(circuit);
      report();
    },
    [current, show, report]
  );

  const undo = useCallback(() => step(past, future), [step]);
  const redo = useCallback(() => step(future, past), [step]);
  const reset = useCallback(() => {
    past.current = [];
    future.current = [];
    lastGroup.current = undefined;
    report();
  }, [report]);

  return { checkpoint, undo, redo, reset, ...steps };
}
