/**
 * @file browserStore.ts
 * @description Reads and writes this browser's storage, which can be full, switched off or damaged.
 */

import type { ProjectState } from '../types';

/** Read and parse one entry, treating anything unreadable as absent. */
export function readStored<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/**
 * Write one entry, or remove it.
 * @param key - Its name
 * @param value - What to keep, or null to remove it
 * @returns False when the browser refuses. The canvas must still work then
 */
export function writeStored(key: string, value: unknown): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Check that stored data still looks like a circuit. */
export const isCircuit = <T extends ProjectState>(state: T | null | undefined): state is T =>
  Array.isArray(state?.nodes) && Array.isArray(state?.edges);
