/**
 * @file namePlaces.ts
 * @description Where the name of a part stands. It has a usual place, and moves to another one when a
 * wire or a part is in the way.
 */

import type { DigiNode } from '../../types';
import { CIRCUIT_ART } from '../../ui/parts/circuitArt';

/** 'start' and 'end' are above the part too, but reach out to one side only. */
export type NamePlace = 'above' | 'start' | 'end' | 'below' | 'right' | 'left';

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Width of a letter and height of a line of the names, a little more than they take. */
const LETTER = 7.4;
const LINE = 17;
/** Between the name and the part, as in parts.css. */
const ASIDE = 14;
const INSET = 6;
/** Nothing comes closer to a name than this. */
const AIR = 2;

const PLACES: Record<string, NamePlace[]> = { around: ['above', 'start', 'end', 'below'], beside: ['right', 'left'] };

const meet = (a: Rect, b: Rect): boolean => a.left < b.right + AIR && a.right > b.left - AIR && a.top < b.bottom + AIR && a.bottom > b.top - AIR;

const boxOf = ({ position: { x, y }, width = 0, height = 0 }: DigiNode): Rect => ({ left: x, top: y, right: x + (width ?? 0), bottom: y + (height ?? 0) });

/** The room the words of a part take at a place. */
function roomAt(place: NamePlace, node: DigiNode): Rect {
  const { left, top, right, bottom } = boxOf(node);
  const width = node.data.label.length * LETTER;
  const above = { top: top - LINE, bottom: top - 1 };
  const middle = (left + right) / 2;
  const beside = { top: (top + bottom) / 2 - LINE, bottom: (top + bottom) / 2 + LINE };
  switch (place) {
    case 'above':
      return { ...above, left: middle - width / 2, right: middle + width / 2 };
    case 'start':
      return { ...above, left: left + INSET, right: left + INSET + width };
    case 'end':
      return { ...above, left: right - INSET - width, right: right - INSET };
    case 'below':
      return { left: middle - width / 2, right: middle + width / 2, top: bottom + 1, bottom: bottom + LINE };
    case 'right':
      return { ...beside, left: right + ASIDE, right: right + ASIDE + width };
    default:
      return { ...beside, left: left - ASIDE - width, right: left - ASIDE };
  }
}

/**
 * Find a free place for every name.
 * @param nodes - Parts, measured by ReactFlow
 * @param wires - The straight runs of all wires
 * @returns The names that do not stand at their usual place, by id of the part
 */
export function namePlaces(nodes: DigiNode[], wires: readonly Rect[]): Map<string, NamePlace> {
  const parts = nodes.filter(({ type }) => type !== 'junction').map((node) => ({ id: node.id, box: boxOf(node) }));
  const moved = new Map<string, NamePlace>();
  for (const node of nodes) {
    const places = PLACES[CIRCUIT_ART[node.type ?? '']?.words ?? ''];
    if (!places || !node.width || !node.data.label) continue;
    const free = places.find((place) => {
      const room = roomAt(place, node);
      return !wires.some((wire) => meet(room, wire)) && !parts.some(({ id, box }) => id !== node.id && meet(room, box));
    });
    // Nowhere is free: then it is best found where it always is.
    if (free && free !== places[0]) moved.set(node.id, free);
  }
  return moved;
}
