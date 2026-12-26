/**
 * @file align.test.ts
 * @description Lines parts up by their middles, whatever their sizes, and leaves the others alone.
 */

import type { DigiNode } from '../../types';
import { align } from './align';

const part = (id: string, x: number, y: number, width = 40): DigiNode => ({ id, type: 'nmos', position: { x, y }, width, height: 40, data: { label: id, value: 0 } });
const nodes = [part('a', 0, 0), part('b', 100, 30, 60), part('c', 300, 50), part('other', 7, 7)];
const ids = new Set(['a', 'b', 'c']);
const placesAfter = (how: Parameters<typeof align>[2]): number[][] => align({ nodes, edges: [] }, ids, how).nodes.map(({ position: { x, y } }) => [x, y]);

test('a column shares the middle, although one part is wider', () => {
  expect(placesAfter('column')).toEqual([[150, 0], [140, 30], [150, 50], [7, 7]]);
});

test('a row shares the height', () => {
  expect(placesAfter('row')).toEqual([[0, 25], [100, 25], [300, 25], [7, 7]]);
});

test('even spacing keeps both ends', () => {
  expect(placesAfter('space')).toEqual([[0, 0], [140, 30], [300, 50], [7, 7]]);
});
