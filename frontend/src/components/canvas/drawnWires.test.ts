/**
 * @file drawnWires.test.ts
 * @description Which wires light up, and which show that current flows, and in which direction.
 * A wire is drawn again only when it looks different.
 */

import { drawnWires } from './drawnWires';
import type { DrawnWiresCache } from './drawnWires';
import { circuitLevels } from './levels';
import type { DigiEdge, DigiNode, NodeData } from '../../types';

const part = (id: string, type: string, data: Partial<NodeData>): DigiNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, value: 0, ...data },
});
const wire: DigiEdge = { id: 'w', source: 'a', target: 'b' };
const draw = (source: DigiNode, target: DigiNode): DigiEdge => drawnWires([source, target], [wire], circuitLevels([source, target], [wire]))[0];

test('a wire that carries a 1 lights up and shows the flow', () => {
  const drawn = draw(part('a', 'input', { value: 1 }), part('b', 'output', { value: 1 }));
  expect(drawn.className).toContain('wire--high');
  expect(drawn.data).toMatchObject({ backwards: false });
});

test('a wire that carries a 0 stays still', () => {
  const drawn = draw(part('a', 'input', {}), part('b', 'output', {}));
  expect(drawn.className).toContain('wire--low');
  expect(drawn.data).toBeUndefined();
});

test('a 1 without current stays still when the current was solved', () => {
  const drawn = draw(part('a', 'vdd', { param: 5, current: 0, voltages: { vdd: 5 } }), part('b', 'nmos', { voltages: {} }));
  expect(drawn.className).toContain('wire--high');
  expect(drawn.data).toBeUndefined();
});

test('more current moves faster, and the other way when it is negative', () => {
  const led = part('b', 'led', {});
  const small = draw(part('a', 'resistor', { current: 0.0005 }), led);
  const large = draw(part('a', 'resistor', { current: -0.05 }), led);
  expect(large.data.seconds).toBeLessThan(small.data.seconds);
  expect(large.data.backwards).toBe(true);
});

describe('drawing again', () => {
  const nodes = [part('a1', 'input', {}), part('y1', 'output', {}), part('r', 'resistor', { current: 0.0005 }), part('l', 'led', {})];
  const edges: DigiEdge[] = [
    { id: 'w1', source: 'a1', target: 'y1' },
    { id: 'w2', source: 'r', target: 'l' },
  ];
  const start = (): { cache: DrawnWiresCache; first: DigiEdge[] } => {
    const cache: DrawnWiresCache = { edges: [], byId: new Map() };
    return { cache, first: drawnWires(nodes, edges, circuitLevels(nodes, edges), undefined, cache) };
  };
  const change = (id: string, data: Partial<NodeData>): DigiNode[] => nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, ...data } } : node));

  const drawAfter = (next: DigiNode[], cache: DrawnWiresCache): DigiEdge[] => drawnWires(next, edges, circuitLevels(next, edges), undefined, cache);

  test('does not happen while a part is dragged', () => {
    const { cache, first } = start();
    const moved = nodes.map((node) => ({ ...node, position: { x: 50, y: 50 } }));
    expect(drawnWires(moved, edges, circuitLevels(moved, edges), undefined, cache)).toBe(first);
  });

  test('happens only for the wire whose level changed', () => {
    const { cache, first } = start();
    const next = drawAfter(change('a1', { value: 1 }), cache);
    expect(next[0].className).toContain('wire--high');
    expect(next[1]).toBe(first[1]);
  });

  test('happens when only the speed of the flow changed', () => {
    const { cache, first } = start();
    const next = drawAfter(change('r', { current: 0.05 }), cache);
    expect(next[0]).toBe(first[0]);
    expect(next[1].data.seconds).toBeLessThan(first[1].data.seconds);
    expect(drawAfter(change('r', { current: 0.051 }), cache)).toBe(next);
  });

  test('happens for the wire that the new one would join', () => {
    const { cache, first } = start();
    const next = drawnWires(nodes, edges, circuitLevels(nodes, edges), 'w1', cache);
    expect(next[0].className).toContain('wire--target');
    expect(next[1]).toBe(first[1]);
  });
});
