/**
 * @file drawnWires.test.ts
 * @description Which wires light up, and which show that current flows, and in which direction.
 * A wire is drawn again only when it looks different.
 */

import { drawnWires } from './drawnWires';
import type { DrawnWiresCache } from './drawnWires';
import { circuitLevels } from './levels';
import { simulate } from '../../logic/simulation';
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

/** A wire between "part/handle" ends. */
const join = (from: string, to: string): DigiEdge => {
  const [[source, sourceHandle = null], [target, targetHandle = null]] = [from, to].map((end) => end.split('/'));
  return { id: `${from}>${to}`, source, sourceHandle, target, targetHandle };
};
/** Which wires move after solving, and which of them backwards. */
const moving = (nodes: DigiNode[], edges: DigiEdge[]): Record<string, boolean> => {
  const solved = simulate(nodes, edges);
  return Object.fromEntries(drawnWires(solved, edges, circuitLevels(solved, edges)).filter(({ data }) => data).map(({ id, data }) => [id, data.backwards]));
};

describe('dashes on a wire with a transistor, a source or a resistor mean amperes', () => {
  /** The circuit of the owner: an NMOS above a PMOS on one source, with their gates joined. */
  const nodes = [part('V1', 'vsource', { param: 5 }), part('N1', 'nmos', { width: 1.2, length: 0.18 }), part('P1', 'pmos', { width: 2.4, length: 0.18 })];
  const edges = [join('V1/s:pos', 'N1/t:d'), join('N1/s:g', 'P1/t:g'), join('N1/s:s', 'P1/t:s'), join('P1/s:d', 'V1/t:neg')];

  test('nothing moves while nothing drives the gates', () => {
    expect(moving(nodes, edges)).toEqual({});
  });

  test.each([0, 1])('nothing moves with an Input at %i on the gates, although the source is a live 1', (value) => {
    const withInput = [...edges, join('A', 'N1/t:g')];
    const all = [...nodes, part('A', 'input', { value })];
    expect(moving(all, withInput)).toEqual({});
    expect(circuitLevels(simulate(all, withInput), withInput).wires.get('V1/s:pos>N1/t:d')).toBe('high');
  });

  test('a known current goes around from the plus side, however the wires were drawn', () => {
    const loop = [part('V1', 'vsource', { param: 5 }), part('R1', 'resistor', { param: 100 }), part('G', 'ground', {})];
    expect(moving(loop, [join('V1/s:pos', 'R1/t:a'), join('V1/s:neg', 'R1/t:b')])).toEqual({ 'V1/s:pos>R1/t:a': false, 'V1/s:neg>R1/t:b': true });
  });

  test('where a wire branches, each arm goes by the part at its own end', () => {
    const three = [part('V1', 'vsource', { param: 5 }), part('J', 'junction', {}), part('R1', 'resistor', { param: 100 }), part('R2', 'resistor', { param: 100 })];
    const wires = [join('V1/s:pos', 'J/t:dot'), join('J/s:dot', 'R1/t:a'), join('J/s:dot', 'R2/t:a'), join('R1/s:b', 'V1/t:neg'), join('R2/s:b', 'V1/t:neg')];
    expect(moving(three, wires)).toEqual(Object.fromEntries(wires.map(({ id }) => [id, false])));
  });
});

test('more current moves faster', () => {
  const loop = [join('V1/s:pos', 'R1/t:a'), join('R1/s:b', 'V1/t:neg')];
  const speedAt = (param: number): number => {
    const solved = simulate([part('V1', 'vsource', { param: 5 }), part('R1', 'resistor', { param })], loop);
    return drawnWires(solved, loop, circuitLevels(solved, loop))[0].data.seconds;
  };
  expect(speedAt(100)).toBeLessThan(speedAt(10000));
});

describe('drawing again', () => {
  const nodes = [part('a1', 'input', {}), part('y1', 'output', {}), part('r', 'resistor', { current: 0.0005, voltages: { a: 5, b: 2 } }), part('l', 'led', {})];
  const edges: DigiEdge[] = [
    { id: 'w1', source: 'a1', target: 'y1' },
    { id: 'w2', source: 'r', sourceHandle: 's:b', target: 'l', targetHandle: 't:anode' },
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
