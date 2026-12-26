/**
 * @file arrangeInRows.ts
 * @description Puts the parts in rows, in the order they were added.
 */

import type { DigiNode } from '../../types';
import { isJunction } from '../../logic/wiring/pins';

const IN_A_ROW = 4;
const STEP = { x: 220, y: 140 };
const START = { x: 100, y: 80 };

/** Every part at its place in the rows. Junctions follow their wires, which is up to the caller. */
export function arrangeInRows(nodes: DigiNode[]): DigiNode[] {
  let nth = 0;
  return nodes.map((node) => {
    if (isJunction(node)) return node;
    const position = { x: START.x + (nth % IN_A_ROW) * STEP.x, y: START.y + Math.floor(nth / IN_A_ROW) * STEP.y };
    nth += 1;
    return { ...node, position };
  });
}
