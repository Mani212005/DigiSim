/**
 * @file localWork.ts
 * @description What is stored of a circuit, and the project changes kept in this browser that the
 * server has not confirmed yet.
 */

import type { DigiEdge, DigiNode, ProjectState } from '../types';
import { isCircuit, readStored, writeStored } from './browserStore';
import { elementsIn } from './library/elements';
import { isOwn } from './library/personalLibrary';
import { withoutResults } from './simulation/liveState';

const LAST_PROJECT_KEY = 'digisim.lastProject';
const unsavedKey = (projectId: number): string => `digisim.unsaved.${projectId}`;

/** A project's unconfirmed changes and the saved revision they were made on. */
export interface UnsavedCopy {
  revision: number;
  state: ProjectState;
}

/**
 * Keep what defines a circuit and drop what the canvas and the simulation add, so
 * that clicking, opening or solving a circuit does not count as changing it. The user's own elements go
 * along, so that the circuit also opens in a browser without them.
 * @param nodes - Canvas nodes
 * @param edges - Canvas edges
 * @returns The circuit to store
 */
export function toStoredCircuit(nodes: DigiNode[], edges: DigiEdge[]): ProjectState {
  const elements = elementsIn(nodes).filter(({ id }) => isOwn(id));
  return {
    nodes: withoutResults(nodes).map(({ selected, dragging, width, height, positionAbsolute, ...node }) => node),
    edges: edges.map(({ selected, ...edge }) => edge),
    ...(elements.length > 0 && { elements }),
  };
}

/** Write down a stored circuit, to see whether it was edited. Older copies still hold results. */
export const textOf = (state: ProjectState): string => JSON.stringify({ ...state, nodes: withoutResults(state.nodes) });

/** Keep changes the server has not confirmed. False when this browser refuses. */
export const saveUnsaved = (projectId: number, copy: UnsavedCopy | null): boolean =>
  writeStored(unsavedKey(projectId), copy);
export const readUnsaved = (projectId: number): UnsavedCopy | null => {
  const copy = readStored<UnsavedCopy>(unsavedKey(projectId));
  return isCircuit(copy?.state) ? copy : null;
};

/** Remember which project was open, and whose it was, so a reload can return to it. */
export const saveLastProject = (last: { userId: number; projectId: number } | null): void =>
  void writeStored(LAST_PROJECT_KEY, last);
export const readLastProject = (): { userId: number; projectId: number } | null =>
  readStored(LAST_PROJECT_KEY);
