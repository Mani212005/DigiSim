/**
 * @file useSweep.ts
 * @description Works out one voltage or current for every voltage of a source: again when the circuit
 * or the question changes, but not when a part only moves or a level changes.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { withoutResults } from '../logic/simulation/liveState';
import { sweep } from '../logic/simulation/sweep';
import type { SweepRequest, SweepResult } from '../logic/simulation/sweep';
import type { DigiEdge, DigiNode } from '../types';

/** Waits this long for the next change, as a big circuit can take most of a second. */
const WAIT_MS = 150;

export interface Swept {
  result: SweepResult;
  /** The question it answers, which can be the one before while the next is worked out. */
  request: SweepRequest;
}

/**
 * Sweep the circuit on the canvas.
 * @param nodes - Parts
 * @param edges - Wires
 * @param request - What to turn and what to measure, or undefined while that is not known
 * @returns The latest answer
 */
export function useSweep(nodes: DigiNode[], edges: DigiEdge[], request: SweepRequest | undefined): Swept | undefined {
  const [swept, setSwept] = useState<Swept>();
  const circuit = useMemo(
    () => JSON.stringify([withoutResults(nodes).map(({ id, type, data }) => [id, type, data]), edges.map(({ source, sourceHandle, target, targetHandle }) => [source, sourceHandle, target, targetHandle])]),
    [nodes, edges]
  );
  const question = request && JSON.stringify(request);
  const latest = useRef({ nodes, edges });
  latest.current = { nodes, edges };

  useEffect(() => {
    if (!question) {
      setSwept(undefined);
      return undefined;
    }
    const asked = JSON.parse(question) as SweepRequest;
    const timer = setTimeout(() => setSwept({ result: sweep(latest.current, asked), request: asked }), WAIT_MS);
    return () => clearTimeout(timer);
  }, [circuit, question]);
  return swept;
}
