/**
 * @file useDrafts.ts
 * @description Keeps the canvas in this browser while no project is open, and lets the user compare
 * when another tab changed the same circuit.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Drafts } from '../logic/drafts';
import type { DigiEdge, DigiNode, ProjectState } from '../types';

/** How often a changing canvas is kept. */
const DRAFT_MS = 400;
const FULL_MESSAGE =
  'This browser has no room to keep your circuit. Export it or put it in a project before you close this tab.';

interface Options {
  drafts: Drafts;
  /** Whether the canvas belongs to no project. */
  isLoose: boolean;
  /** The main circuit, and the user's elements: when these change there is something to keep. */
  nodes: DigiNode[];
  edges: DigiEdge[];
  elements: unknown;
  /** Gives the main circuit as it is to be stored. */
  stored: () => ProjectState;
  show: (circuit: ProjectState) => void;
  onProblem: (message: string) => void;
}

export interface OtherDraft {
  /** Parts of the circuit from another tab; undefined when there is none. */
  parts?: number;
  /** Let the two change places. */
  show: () => void;
  /** Keep only the one on the canvas. */
  drop: () => void;
}

/**
 * Keep the canvas in this browser.
 * @param options - The circuits kept here, and the canvas
 * @returns A way to keep it right now, and the circuit that another tab made of it
 */
export function useDrafts({
  drafts,
  isLoose,
  nodes,
  edges,
  elements,
  stored,
  show,
  onProblem,
}: Options): { keep: () => void; other: OtherDraft } {
  const lastParts = useCallback(() => drafts.others().pop()?.nodes.length, [drafts]);
  const [parts, setParts] = useState(lastParts);
  /** Said once, not at every try. */
  const isRefused = useRef(false);

  const keep = useCallback(() => {
    const isKept = drafts.save(stored());
    if (!isKept && !isRefused.current) onProblem(FULL_MESSAGE);
    isRefused.current = !isKept;
    setParts(lastParts());
  }, [drafts, stored, onProblem, lastParts]);

  // A steady timer, because a running simulation changes the canvas too often to wait for quiet.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ isLoose, keep });
  latest.current = { isLoose, keep };
  useEffect(() => {
    if (!isLoose || timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      if (latest.current.isLoose) latest.current.keep();
    }, DRAFT_MS);
  }, [nodes, edges, elements, isLoose]);

  // Other tabs set circuits aside too.
  useEffect(() => {
    const onStorage = (): void => setParts(lastParts());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [lastParts]);

  const showOther = (): void => {
    keep();
    const circuit = isRefused.current ? null : drafts.showOther();
    if (circuit) show(circuit);
    setParts(lastParts());
  };
  const drop = (): void => {
    drafts.dropOthers();
    setParts(undefined);
  };
  return { keep, other: { parts: isLoose ? parts : undefined, show: showOther, drop } };
}
