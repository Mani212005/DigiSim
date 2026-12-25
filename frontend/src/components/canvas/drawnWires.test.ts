/**
 * @file drawnWires.test.ts
 * @description Tests that a wire is drawn again only when something about it changed.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { drawnWires } from './drawnWires';
import type { DrawnWiresCache } from './drawnWires';

test('keeps the wires that stay the same, and all of them while dragging', () => {
  const nodes: DigiNode[] = [
    { id: 'a1', type: 'input', position: { x: 0, y: 0 }, data: { label: 'A1', value: 0 } },
    { id: 'y1', type: 'output', position: { x: 200, y: 0 }, data: { label: 'Y1', value: 0 } },
    { id: 'a2', type: 'input', position: { x: 0, y: 100 }, data: { label: 'A2', value: 1 } },
    { id: 'y2', type: 'output', position: { x: 200, y: 100 }, data: { label: 'Y2', value: 1 } },
  ];
  const edges: DigiEdge[] = [
    { id: 'w1', source: 'a1', target: 'y1' },
    { id: 'w2', source: 'a2', target: 'y2' },
  ];
  const cache: DrawnWiresCache = { edges: [], byId: new Map() };
  const first = drawnWires(nodes, edges, undefined, cache);

  const movedNodes = nodes.map((n, i) => (i === 0 ? { ...n, position: { x: 50, y: 50 } } : n));
  const afterDrag = drawnWires(movedNodes, edges, undefined, cache);
  expect(afterDrag).toBe(first);

  const flippedNodes = movedNodes.map((n) =>
    n.id === 'a1' || n.id === 'y1' ? { ...n, data: { ...n.data, value: 1 } } : n
  );
  const afterFlip = drawnWires(flippedNodes, edges, undefined, cache);
  expect(afterFlip[0]).not.toBe(first[0]);
  expect(afterFlip[0].animated).toBe(true);
  expect(afterFlip[1]).toBe(first[1]);
});
