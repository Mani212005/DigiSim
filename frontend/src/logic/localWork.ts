/**
 * @file localWork.ts
 * @description Copies of circuits kept in this browser: the canvas of someone without an open
 * project, and project changes the server has not confirmed yet.
 */

import type { DigiEdge, DigiNode, ProjectState } from '../types';
import { elementsIn } from './library/elements';
import { isOwn } from './library/personalLibrary';

const DRAFT_KEY = 'digisim.draft';
const LAST_PROJECT_KEY = 'digisim.lastProject';
const unsavedKey = (projectId: number): string => `digisim.unsaved.${projectId}`;

/** A project's unconfirmed changes and the saved revision they were made on. */
export interface UnsavedCopy {
  revision: number;
  state: ProjectState;
}

/** Read and parse one entry, treating anything unreadable as absent. */
function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Write or remove one entry. Storage can be full or switched off, and the canvas must still work. */
function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* nothing else to fall back to */
  }
}

/** Check that stored data still looks like a circuit. */
const isCircuit = (state: ProjectState | null | undefined): state is ProjectState =>
  Array.isArray(state?.nodes) && Array.isArray(state?.edges);

/**
 * Keep what defines a circuit and drop what the canvas adds while showing it, so
 * that clicking or opening a circuit does not count as changing it. The user's own elements go
 * along, so that the circuit also opens in a browser without them.
 * @param nodes - Canvas nodes
 * @param edges - Canvas edges
 * @returns The circuit to store
 */
export function toStoredCircuit(nodes: DigiNode[], edges: DigiEdge[]): ProjectState {
  const elements = elementsIn(nodes).filter(({ id }) => isOwn(id));
  return {
    nodes: nodes.map(({ selected, dragging, width, height, positionAbsolute, ...node }) => node),
    edges: edges.map(({ selected, ...edge }) => edge),
    ...(elements.length > 0 && { elements }),
  };
}

export const saveDraft = (state: ProjectState | null): void => write(DRAFT_KEY, state);
export const readDraft = (): ProjectState | null => {
  const draft = read<ProjectState>(DRAFT_KEY);
  return isCircuit(draft) ? draft : null;
};

export const saveUnsaved = (projectId: number, copy: UnsavedCopy | null): void =>
  write(unsavedKey(projectId), copy);
export const readUnsaved = (projectId: number): UnsavedCopy | null => {
  const copy = read<UnsavedCopy>(unsavedKey(projectId));
  return isCircuit(copy?.state) ? copy : null;
};

/** Remember which project was open, and whose it was, so a reload can return to it. */
export const saveLastProject = (last: { userId: number; projectId: number } | null): void =>
  write(LAST_PROJECT_KEY, last);
export const readLastProject = (): { userId: number; projectId: number } | null =>
  read(LAST_PROJECT_KEY);
