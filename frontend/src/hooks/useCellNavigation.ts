/**
 * @file useCellNavigation.ts
 * @description Looking inside elements: which one is open on the canvas, what is around it, and the
 * way back. The user's own elements can be edited there, and every copy follows. Ready-made cells
 * can only be looked at.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { DigiNode, ProjectState } from '../types';
import { CellRegistry } from '../logic/hierarchy/CellRegistry';
import { dropLostWires, ELEMENT, elementsIn, withContents } from '../logic/library/elements';
import { findElement, isOwn, saveElements } from '../logic/library/personalLibrary';
import { textOf, toStoredCircuit } from '../logic/localWork';
import type { CircuitHistory, HistorySteps } from './useCircuitHistory';

/** Quiet time before changes inside an element are stored. */
const STORE_MS = 800;

/** One step inward, with everything needed to step out again. */
interface Level {
  label: string;
  /** The user's own element that is open, or undefined for a cell that can only be looked at. */
  elementId?: string;
  /** The canvas around it, and its undo steps. */
  outer: ProjectState;
  outerHistory: HistorySteps;
}

interface Options {
  /** The circuit on the canvas, at any level. */
  circuit: MutableRefObject<ProjectState>;
  history: CircuitHistory;
  /** Puts a circuit on the canvas. */
  show: (circuit: ProjectState) => void;
  onProblem: (message: string) => void;
}

export interface CellNavigation {
  /** Names of the open elements, from the outermost. */
  path: string[];
  /** Whether the open cell can only be looked at. */
  isReadOnly: boolean;
  /** The main circuit, while an element is open. */
  root: ProjectState | undefined;
  /** Go back to the main circuit (0) or to an outer element. Returns what is then on the canvas. */
  leaveTo: (depth: number) => ProjectState;
  /** Store the changes made inside the open element. */
  store: () => void;
  /** Whether a part would put an element inside itself. */
  wouldContainItself: (part: DigiNode) => boolean;
}

/** Ask the canvas to show what an element is made of. */
export const openElement = (componentId: string): void => {
  window.dispatchEvent(new CustomEvent('digisim:drilldown_digital', { detail: { componentId } }));
};

/** The way into a part that is made of others, or undefined for any other part. */
export function insideOf({ id, type, data }: Pick<DigiNode, 'id' | 'type' | 'data'>): (() => void) | undefined {
  if (type === ELEMENT) return () => openElement(data.subcircuitRef ?? '');
  if (type !== 'subckt') return undefined;
  const { cellName = 'INVERTER', params = {} } = data;
  return () => void window.dispatchEvent(new CustomEvent('digisim:drilldown', { detail: { cellName, params, nodeId: id } }));
}

/**
 * Keep track of the open elements.
 * @param options - The canvas, its history, and how to show a circuit
 * @returns Where the user is, and the ways out
 */
export function useCellNavigation({ circuit, history, show, onProblem }: Options): CellNavigation {
  const [levels, setLevels] = useState<Level[]>([]);
  const current = useRef(levels);
  current.current = levels;
  const { takeSteps, putSteps } = history;

  /** Move to another depth. Kept in a ref too, so that two moves in a row see each other. */
  const goTo = useCallback((next: Level[]) => {
    current.current = next;
    setLevels(next);
  }, []);

  /** Write an element's contents to the library, for all its copies. */
  const storeContents = useCallback(
    (elementId: string | undefined, contents: ProjectState): void => {
      const element = findElement(elementId);
      if (!element) return;
      const { nodes, edges } = toStoredCircuit(contents.nodes, contents.edges);
      if (textOf(element.subcircuit) === textOf({ nodes, edges })) return;
      if (!saveElements([withContents(element, { nodes, edges })])) {
        onProblem('This browser could not store the element. Free some space and try again.');
      }
    },
    [onProblem]
  );

  const { hasSteps } = history;
  const store = useCallback(() => {
    const open = current.current[current.current.length - 1];
    if (open?.elementId && hasSteps()) storeContents(open.elementId, circuit.current);
  }, [circuit, hasSteps, storeContents]);

  const enter = useCallback(
    (label: string, elementId: string | undefined, contents: ProjectState) => {
      store();
      goTo([...current.current, { label, elementId, outer: circuit.current, outerHistory: takeSteps() }]);
      show(contents);
    },
    [circuit, store, goTo, takeSteps, show]
  );

  const leaveTo = useCallback(
    (depth: number): ProjectState => {
      const inner = current.current.slice(depth).reverse();
      if (inner.length === 0) return circuit.current;
      store();
      let shown = circuit.current;
      for (const [nth, { outer, outerHistory }] of Array.from(inner.entries())) {
        shown = dropLostWires(outer);
        putSteps(outerHistory);
        // The element around it lost a wire, so it changed as well.
        if (shown !== outer) storeContents(inner[nth + 1]?.elementId, shown);
      }
      goTo(current.current.slice(0, depth));
      show(shown);
      return shown;
    },
    [circuit, store, storeContents, goTo, putSteps, show]
  );

  // Elements ask to be opened with an event, because ReactFlow draws them.
  useEffect(() => {
    const onElement = (event: Event): void => {
      const element = findElement((event as CustomEvent<{ componentId: string }>).detail?.componentId);
      if (!element) return;
      const open = current.current.findIndex(({ elementId }) => elementId === element.id);
      if (open >= 0) leaveTo(open + 1);
      else enter(element.name, isOwn(element.id) ? element.id : undefined, element.subcircuit);
    };
    const onCell = (event: Event): void => {
      const { cellName, params } = (event as CustomEvent<{ cellName?: string; params?: Record<string, number | string> }>).detail ?? {};
      if (!cellName) return;
      const contents = CellRegistry.instantiateSchematic(cellName, params ?? {}, `sub_${Date.now()}`);
      if (contents.nodes.length === 0) onProblem(`There is no drawing of the cell "${cellName}".`);
      else enter(cellName, undefined, contents);
    };
    window.addEventListener('digisim:drilldown_digital', onElement);
    window.addEventListener('digisim:drilldown', onCell);
    return () => {
      window.removeEventListener('digisim:drilldown_digital', onElement);
      window.removeEventListener('digisim:drilldown', onCell);
    };
  }, [enter, leaveTo, onProblem]);

  // Store while the user works, not only on the way out. The circuit is a new object after each change.
  const contents = circuit.current;
  const { nodes, edges } = contents;
  const isOpen = levels.length > 0;
  /** A steady timer: a clock changes the canvas too often to wait for quiet. */
  const storeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!isOpen || storeTimer.current) return;
    storeTimer.current = setTimeout(() => {
      storeTimer.current = null;
      store();
    }, STORE_MS);
  }, [nodes, edges, isOpen, store]);

  const wouldContainItself = useCallback((part: DigiNode): boolean => {
    const open = new Set(current.current.map(({ elementId }) => elementId));
    return elementsIn([part]).some(({ id }) => open.has(id));
  }, []);

  const path = useMemo(() => levels.map(({ label }) => label), [levels]);
  const isReadOnly = isOpen && levels[levels.length - 1].elementId === undefined;
  return { path, isReadOnly, root: levels[0]?.outer, leaveTo, store, wouldContainItself };
}
