/**
 * @file align.ts
 * @description Puts selected parts in a column or a row, or the same distance apart.
 */

import { settleJunctions } from '../../logic/wiring/editWires';
import { isJunction } from '../../logic/wiring/pins';
import type { DigiNode, ProjectState } from '../../types';

export type Alignment = 'column' | 'row' | 'space';

type Axis = 'x' | 'y';

const sizeOn = (node: DigiNode, axis: Axis): number => (axis === 'x' ? node.width : node.height) ?? 0;
const middleOn = (node: DigiNode, axis: Axis): number => node.position[axis] + sizeOn(node, axis) / 2;

/**
 * Line parts up by their middles. The dots of the wires follow.
 * @param circuit - The canvas
 * @param ids - The parts to move
 * @param how - In a column, in a row, or evenly spaced along the way they already spread
 * @returns The circuit with the parts moved
 */
export function align({ nodes, edges, ...rest }: ProjectState, ids: ReadonlySet<string>, how: Alignment): ProjectState {
  const parts = nodes.filter((node) => ids.has(node.id) && !isJunction(node));
  if (parts.length < 2) return { nodes, edges, ...rest };
  const spread = (axis: Axis): [number, number] => {
    const middles = parts.map((node) => middleOn(node, axis));
    return [Math.min(...middles), Math.max(...middles)];
  };
  const wide = ([low, high]: [number, number]): number => high - low;

  const axis: Axis = how === 'column' ? 'x' : how === 'row' ? 'y' : wide(spread('x')) >= wide(spread('y')) ? 'x' : 'y';
  const [low, high] = spread(axis);
  const inOrder = [...parts].sort((a, b) => middleOn(a, axis) - middleOn(b, axis));
  const middles = new Map(inOrder.map(({ id }, nth) => [id, how === 'space' ? low + ((high - low) * nth) / (inOrder.length - 1) : (low + high) / 2]));

  const moved = nodes.map((node) => {
    const middle = middles.get(node.id);
    return middle === undefined ? node : { ...node, position: { ...node.position, [axis]: Math.round(middle - sizeOn(node, axis) / 2) } };
  });
  return { nodes: settleJunctions(moved, edges), edges, ...rest };
}
