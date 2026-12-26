/**
 * @file drafts.ts
 * @description The circuit of someone without an open project, kept in this browser. All tabs share
 * one place for it, so each save names the version it started from. A tab that changed another
 * version than the newest one puts its own first and keeps the other beside it.
 */

import type { ProjectState } from '../types';
import { isCircuit, readStored, writeStored } from './browserStore';
import { withoutResults } from './simulation/liveState';

const DRAFT_KEY = 'digisim.draft';
const OTHERS_KEY = 'digisim.draft.others';

/** A kept circuit. Copies from before there were versions have none. */
interface Version {
  version?: string;
  state: ProjectState;
}

export interface Drafts {
  /** Read the newest circuit, and go on from it. */
  read: () => ProjectState | null;
  /** Keep the circuit if it changed since this tab last read or kept it. False when the browser refuses. */
  save: (circuit: ProjectState) => boolean;
  /** Forget the circuit, because it was put into a project. */
  discard: () => void;
  /** Circuits from other tabs that were set aside, oldest first. */
  others: () => ProjectState[];
  /** Change places with the one set aside last, and go on from it. */
  showOther: () => ProjectState | null;
  /** Forget all that were set aside. */
  dropOthers: () => void;
}

const newVersion = (): string => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const readVersion = (value: (ProjectState & { version?: string }) | null): Version | null => {
  if (!isCircuit(value)) return null;
  const { version, ...state } = value;
  return { version, state };
};
const readNewest = (): Version | null => readVersion(readStored(DRAFT_KEY));
const readOthers = (): Version[] => {
  const stored = readStored<ProjectState[]>(OTHERS_KEY);
  return Array.isArray(stored) ? stored.flatMap((value) => readVersion(value) ?? []) : [];
};
const write = ({ version, state }: Version): boolean => writeStored(DRAFT_KEY, { ...state, version });
const writeOthers = (others: Version[]): boolean =>
  writeStored(OTHERS_KEY, others.length > 0 ? others.map(({ version, state }) => ({ ...state, version })) : null);

/** The drawing as text, without the elements that go along: those follow the library by themselves. */
const drawingOf = ({ nodes, edges }: ProjectState): string => JSON.stringify([withoutResults(nodes), edges]);
const elementsOf = ({ elements }: ProjectState): string => JSON.stringify(elements ?? []);

/** Open the kept circuits for one tab. */
export function openDrafts(): Drafts {
  /** The version this tab goes on from, and what it held. */
  let base: { version?: string; drawing?: string; elements?: string } = {};
  const goOnFrom = ({ version, state }: Version): void => {
    base = { version, drawing: drawingOf(state), elements: elementsOf(state) };
  };

  return {
    read: () => {
      const newest = readNewest();
      base = {};
      if (newest) goOnFrom(newest);
      return newest?.state ?? null;
    },
    save: (circuit) => {
      const drawing = drawingOf(circuit);
      const isSameDrawing = drawing === base.drawing;
      if (isSameDrawing && elementsOf(circuit) === base.elements) return true;
      const newest = readNewest();
      if (newest && newest.version !== base.version) {
        if (isSameDrawing) return true;
        if (drawingOf(newest.state) === drawing) {
          goOnFrom(newest);
          return true;
        }
        // What this tab kept before is an older version of the circuit it is about to keep.
        const others = readOthers().filter(
          ({ version, state }) => (version === undefined || version !== base.version) && drawingOf(state) !== drawingOf(newest.state)
        );
        if (!writeOthers([...others, newest])) return false;
      }
      const mine = { version: newVersion(), state: circuit };
      if (!write(mine)) return false;
      goOnFrom(mine);
      return true;
    },
    discard: () => {
      if (readNewest()?.version === base.version) writeStored(DRAFT_KEY, null);
      base = {};
    },
    others: () => readOthers().map(({ state }) => state),
    showOther: () => {
      const others = readOthers();
      const other = others.pop();
      if (!other) return null;
      const newest = readNewest();
      if (!writeOthers(newest ? [...others, newest] : others) || !write(other)) return null;
      goOnFrom(other);
      return other.state;
    },
    dropOthers: () => void writeOthers([]),
  };
}
