/**
 * @file personalLibrary.ts
 * @description The elements a user made, kept in this browser. The list, the canvas and the
 * simulator all read them here. Older versions put six ready-made gates into every library; those
 * are taken out again, but circuits that use them still find them.
 */

import type { CustomComponentDefinition } from '../../types';
import { STANDARD_CELL_DEFS } from './standardCells';

const KEY = 'customComponents';
/** Set by older versions once they had added the ready-made gates. */
const OLD_SEED_KEY = 'digisim_std_cells_version';
const CHANGED = 'digisim:library_updated';

type Library = readonly CustomComponentDefinition[];

const EMPTY: Library = [];
let storedText: string | null = null;
/** Everything stored, with the deleted elements that circuits may still use. */
let stored: Library = EMPTY;
/** What the user sees. */
let elements: Library = EMPTY;
/** O(1) lookup by element id for stored elements. */
let storedById = new Map<string, CustomComponentDefinition>();
/** Monotonic revision incremented whenever stored library content changes. */
let storedVersion = 0;

const standardById = new Map(STANDARD_CELL_DEFS.map((cell) => [cell.id, cell]));
const shippedText = new Map(STANDARD_CELL_DEFS.map((cell) => [cell.id, JSON.stringify(cell)]));

/** Whether an element is a ready-made gate exactly as it was shipped. One that was changed is the user's. */
const isShipped = (element: CustomComponentDefinition): boolean => shippedText.get(element.id) === JSON.stringify(element);

/** Read the stored elements, once per change. */
function readStored(): Library {
  let text: string | null = null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    /* storage unavailable: the library is empty */
  }
  if (text === storedText) return stored;
  storedText = text;
  try {
    const parsed: unknown = JSON.parse(text ?? '[]');
    stored = Array.isArray(parsed) ? parsed.filter((element) => !isShipped(element)) : EMPTY;
  } catch {
    stored = EMPTY;
  }
  elements = stored.filter(({ deleted }) => !deleted);
  storedById = new Map(stored.map((element) => [element.id, element]));
  storedVersion += 1;
  return stored;
}

/** The user's elements. The same array until the library changes. */
export function readLibrary(): Library {
  readStored();
  return elements;
}

/**
 * Replace the whole library.
 * @param next - All elements to keep
 * @returns False when the browser could not store them
 */
function writeLibrary(next: Library): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}

/**
 * Add elements, or replace the ones with the same id.
 * @param added - Elements to store
 * @returns False when the browser could not store them
 */
export function saveElements(added: Library): boolean {
  return writeLibrary(Array.from(new Map([...readStored(), ...added].map((element) => [element.id, element])).values()));
}

/**
 * Find what a placed element is made of, including the gates that older circuits use.
 * @param id - Element id
 * @returns The definition, or undefined when this browser does not have it
 */
export function findElement(id: string | undefined): CustomComponentDefinition | undefined {
  if (!id) return undefined;
  readStored();
  return storedById.get(id) ?? standardById.get(id);
}

/**
 * Return a snapshot lookup function for the current library so tight synchronous loops
 * read localStorage once instead of on every pin or node.
 * @returns O(1) lookup function from element id to definition
 */
export function getElementLookup(): (id: string | undefined) => CustomComponentDefinition | undefined {
  readStored();
  const ownMap = storedById;
  return (id) => (id ? ownMap.get(id) ?? standardById.get(id) : undefined);
}

/**
 * Current library revision number (changes whenever stored custom elements change).
 * @returns Monotonic revision integer
 */
export function libraryVersion(): number {
  readStored();
  return storedVersion;
}

/** Whether the user may change an element. The ready-made gates of older circuits stay as they are. */
export const isOwn = (id: string): boolean => {
  readStored();
  return storedById.has(id);
};

/**
 * Take an element out of My Library. Circuits and elements that use it keep working.
 * @param element - Element to delete
 * @returns False when the browser could not store the change
 */
export const deleteElement = (element: CustomComponentDefinition): boolean =>
  saveElements([{ ...element, deleted: true, updatedAt: new Date().toISOString() }]);

/**
 * Take over the elements that came with a circuit, as when a project is opened in another browser.
 * What this browser already has stays, unless the circuit brings a newer version.
 * @param brought - Elements stored with the circuit
 */
export function adoptElements(brought: Library): void {
  const isNews = (element: CustomComponentDefinition): boolean => {
    const own = readStored().find(({ id }) => id === element.id);
    return !own || element.updatedAt > own.updatedAt;
  };
  const news = brought.filter(isNews);
  if (news.length > 0) saveElements(news);
}

/**
 * Remember an answer about each element until the library changes.
 * @param compute - Works the answer out
 * @param whileComputing - Answer for an element that is found inside itself
 * @returns The remembering function
 */
export function perLibrary<T>(compute: (element: CustomComponentDefinition) => T, whileComputing: T): (element: CustomComponentDefinition) => T {
  let library = stored;
  let known = new Map<string, T>();
  return (element) => {
    if (library !== readStored()) {
      library = readStored();
      known = new Map();
    }
    if (!known.has(element.id)) {
      known.set(element.id, whileComputing);
      known.set(element.id, compute(element));
    }
    return known.get(element.id)!;
  };
}

/** Take the ready-made gates out of a library that still holds them. Does nothing the second time. */
export function removeShippedCells(): void {
  try {
    if (localStorage.getItem(OLD_SEED_KEY) === null) return;
    if (writeLibrary(readStored())) localStorage.removeItem(OLD_SEED_KEY);
  } catch {
    /* storage unavailable: nothing is stored either */
  }
}

/**
 * Follow the library, also when another tab changes it.
 * @param onChange - Called after every change
 * @returns Stops following
 */
export function subscribeToLibrary(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener('storage', onChange);
  };
}
