/**
 * @file circuitIds.ts
 * @description Hands out ids for new parts and wires that no loaded circuit already uses.
 */

import type { ProjectState } from '../types';

/** Lowest id for a user's part; the starting canvas uses the ones below. */
const FIRST = 5;

let next = FIRST;

/** An unused id. */
export const newId = (): string => `${next++}`;

/**
 * Keep new ids clear of the ones in a circuit. Wires carry a number too, as in "w12".
 * @param circuit - Circuit that is now on the canvas
 */
export function reserveIds({ nodes, edges }: ProjectState): void {
  for (const { id } of [...nodes, ...edges]) {
    const number = Number(id.replace(/^w/, ''));
    if (Number.isFinite(number)) next = Math.max(next, number + 1);
  }
}
