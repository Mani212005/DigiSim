/**
 * @file nextOption.test.ts
 * @description The arrow keys move through rows of tiles the way they look.
 */

import { nextOption } from './nextOption';
import type { Place } from './nextOption';

const at = (left: number, top: number): Place => ({ left, right: left + 100, top, bottom: top + 100 });
// Three on top, two below that stand further to the right.
const TILES = [at(0, 0), at(100, 0), at(200, 0), at(110, 120), at(210, 120)];

test.each([
  [-1, 'ArrowDown', 0],
  [-1, 'ArrowUp', 4],
  [0, 'ArrowRight', 1],
  [0, 'ArrowLeft', 4],
  [4, 'ArrowRight', 0],
  [0, 'ArrowDown', 3],
  [2, 'ArrowDown', 4],
  [4, 'ArrowUp', 2],
  [4, 'ArrowDown', 0],
  [1, 'ArrowUp', 4],
] as const)('from %i, %s leads to %i', (from, key, to) => {
  expect(nextOption(TILES, from, key)).toBe(to);
});

test('without options there is nowhere to go', () => {
  expect(nextOption([], -1, 'ArrowDown')).toBe(-1);
  expect(nextOption([], -1, 'ArrowUp')).toBe(-1);
});
