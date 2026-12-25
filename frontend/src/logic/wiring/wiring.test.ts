/**
 * @file wiring.test.ts
 * @description Tests for joining wires to wires: the edits, the electrical connections they make,
 * and the routes that are drawn.
 */

import { Position } from 'reactflow';
import type { DigiNode, ProjectState } from '../../types';
import { runSimulation, simulate } from '../simulation';
import { solveCircuit } from '../simulation/solveReport';
import { generateSpiceNetlist } from '../simulation/netlistSpice';
import { canConnect, connect, duplicate, healWires, remove } from './editWires';
import type { Attachment } from './editWires';
import { electricalCircuit, electricalEdges, findNets } from './nets';
import { nearestWire, routeWire, wireCorners } from './routeWire';

const part = (id: string, type: string, data: Partial<DigiNode['data']> = {}): DigiNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, ...data },
});

const pin = (nodeId: string, handle: string | null, type: 'source' | 'target'): Attachment => ({ nodeId, handle, type, x: 0, y: 0 });
const on = (edgeId: string, x = 50, y = 50): Attachment => ({ edgeId, x, y });

/** Draws wires one after another. A number means a point on that wire. Fails when one is refused. */
function draw(nodes: DigiNode[], wires: [Attachment | number, Attachment | number][]): ProjectState {
  let next = 100;
  const newId = (): string => `${next++}`;
  return wires.reduce<ProjectState>(
    (circuit, ends) => {
      const [from, to] = ends.map((end) => (typeof end === 'number' ? on(circuit.edges[end].id) : end));
      const result = connect(circuit, from, to, newId);
      if (!result) throw new Error('refused');
      return result;
    },
    { nodes, edges: [] }
  );
}

const junctions = ({ nodes }: ProjectState): DigiNode[] => nodes.filter(({ type }) => type === 'junction');
const levels = (nodes: DigiNode[]): Record<string, unknown> => Object.fromEntries(nodes.map(({ id, data }) => [id, data.value]));

const FET = { techNode: '180nm' as const, width: 1.2, length: 0.18, nf: 1, autoBulk: true };
const INVERTER = [
  part('in', 'input', { value: 0 }),
  part('vdd', 'vsource', { param: 5 }),
  part('p', 'pmos', FET),
  part('n', 'nmos', FET),
  part('gnd', 'ground'),
  part('out', 'output'),
];

/** The inverter as in a textbook: VIN splits at a dot, VOUT leaves from a dot between the drains. */
const drawInverter = (): ProjectState =>
  draw(INVERTER, [
    [pin('p', 's:g', 'source'), pin('n', 's:g', 'source')],
    [pin('in', null, 'source'), 0],
    [pin('p', 's:d', 'source'), pin('n', 's:d', 'source')],
    [pin('out', null, 'target'), 3],
    [pin('vdd', 's:pos', 'source'), pin('p', 't:s', 'target')],
    [pin('n', 's:s', 'source'), pin('gnd', 't:gnd', 'target')],
  ]);

describe('joining a wire to a wire', () => {
  test('dropping on a wire makes one junction with three wires', () => {
    const circuit = draw([part('a', 'input'), part('x', 'notGate'), part('y', 'notGate')], [
      [pin('a', null, 'source'), pin('x', 'a', 'target')],
      [pin('y', 'a', 'target'), 0],
    ]);
    expect(junctions(circuit)).toHaveLength(1);
    expect(circuit.edges).toHaveLength(3);
    expect(junctions(circuit)[0].position).toEqual({ x: 45, y: 45 });
  });

  test('a fourth wire can join the same junction', () => {
    const three = draw([part('a', 'input'), part('x', 'notGate'), part('y', 'notGate'), part('z', 'notGate')], [
      [pin('a', null, 'source'), pin('x', 'a', 'target')],
      [pin('y', 'a', 'target'), 0],
    ]);
    const [dot] = junctions(three);
    const four = connect(three, pin(dot.id, 's:dot', 'source'), pin('z', 'a', 'target'), () => '200')!;
    expect(four.edges.filter(({ source, target }) => source === dot.id || target === dot.id)).toHaveLength(4);
    expect(levels(simulate(four.nodes.map((n) => (n.id === 'a' ? { ...n, data: { ...n.data, value: 1 } } : n)), four.edges))).toMatchObject({ x: 0, y: 0, z: 0 });
  });

  test('what is offered while drawing is what can be joined', () => {
    const circuit = draw([part('a', 'input'), part('b', 'input'), part('x', 'output'), part('y', 'output')], [
      [pin('a', null, 'source'), pin('x', null, 'target')],
      [pin('b', null, 'source'), pin('y', null, 'target')],
    ]);
    const [first, second] = circuit.edges.map(({ id }) => on(id));
    expect(canConnect(circuit, first, second)).toBe(true);
    expect(canConnect(circuit, first, first)).toBe(false);
    expect(canConnect(circuit, pin('a', null, 'source'), first)).toBe(false);
  });

  test('a wire can run from one wire to another', () => {
    const circuit = draw([part('a', 'input'), part('x', 'output'), part('r', 'resistor'), part('s', 'resistor')], [
      [pin('a', null, 'source'), pin('x', null, 'target')],
      [pin('r', 's:a', 'source'), pin('s', 's:b', 'source')],
      [0, 1],
    ]);
    expect(junctions(circuit)).toHaveLength(2);
    expect(findNets(circuit.nodes, circuit.edges)).toHaveLength(1);
  });

  test('refuses what joins nothing new', () => {
    const nodes = [part('a', 'input'), part('b', 'input'), part('x', 'notGate')];
    const circuit = draw(nodes, [[pin('a', null, 'source'), pin('x', 'a', 'target')]]);
    const wire = circuit.edges[0].id;
    const newId = (): string => '300';
    expect(connect(circuit, on(wire), on(wire, 60), newId)).toBeNull();
    expect(connect(circuit, pin('a', null, 'source'), on(wire), newId)).toBeNull();
    expect(connect(circuit, pin('x', 'a', 'target'), pin('a', null, 'source'), newId)).toBeNull();
    expect(connect(circuit, pin('a', null, 'source'), pin('b', null, 'source'), newId)).toBeNull();
  });

  test('two inputs wired together share what drives either', () => {
    const circuit = draw([part('a', 'input', { value: 1 }), part('g', 'andGate')], [
      [pin('g', 'a', 'target'), pin('g', 'b', 'target')],
      [pin('a', null, 'source'), pin('g', 'a', 'target')],
    ]);
    expect(levels(simulate(circuit.nodes, circuit.edges)).g).toBe(1);
  });
});

describe('deleting', () => {
  const branched = (): ProjectState =>
    draw([part('a', 'input'), part('x', 'notGate'), part('y', 'notGate')], [
      [pin('a', null, 'source'), pin('x', 'a', 'target')],
      [pin('y', 'a', 'target'), 0],
    ]);

  test('a branch leaves no dot and one whole wire', () => {
    const circuit = branched();
    const branch = circuit.edges.find(({ target }) => target === 'y')!;
    const healed = remove(circuit, new Set(), new Set([branch.id]));
    expect(junctions(healed)).toEqual([]);
    expect(healed.edges).toMatchObject([{ source: 'a', target: 'x', targetHandle: 'a' }]);
  });

  test('a part takes its branch with it', () => {
    const healed = remove(branched(), new Set(['y']), new Set());
    expect(healed.nodes.map(({ id }) => id)).toEqual(['a', 'x']);
    expect(healed.edges).toHaveLength(1);
  });

  test('two inputs left on a junction stay wired together', () => {
    const healed = remove(branched(), new Set(['a']), new Set());
    expect(junctions(healed)).toHaveLength(1);
    expect(healed.edges).toHaveLength(2);
    expect(remove(healed, new Set(['y']), new Set())).toMatchObject({ nodes: [{ id: 'x' }], edges: [] });
  });

  test('two drains left on a junction become one wire', () => {
    const healed = remove(drawInverter(), new Set(['out']), new Set());
    expect(junctions(healed)).toHaveLength(1);
    expect(healed.edges).toContainEqual(expect.objectContaining({ source: 'p', sourceHandle: 's:d', target: 'n', targetHandle: 't:d' }));
  });

  test('healing a tidy circuit changes nothing', () => {
    const circuit = drawInverter();
    expect(healWires(circuit)).toEqual(circuit);
  });
});

test('a copy keeps the wires between its parts, even through a dot that was not selected', () => {
  const circuit = drawInverter();
  let next = 500;
  const both = duplicate(circuit, new Set(INVERTER.map(({ id }) => id)), { x: 48, y: 48 }, () => `${next++}`);
  expect(junctions(both)).toHaveLength(4);
  const copies = both.nodes.filter(({ selected }) => selected);
  expect(copies).toHaveLength(8);
  const inputCopy = copies.find(({ type }) => type === 'input')!;
  const high = both.nodes.map((n) => (n.id === inputCopy.id ? { ...n, data: { ...n.data, value: 1 } } : n));
  const result = simulate(high, both.edges);
  expect(result.filter(({ type }) => type === 'output').map(({ data }) => data.value)).toEqual([1, 0]);

  const half = duplicate(circuit, new Set(['in', 'p']), { x: 0, y: 0 }, () => `${next++}`);
  expect(half.nodes.filter(({ selected }) => selected).map(({ type }) => type)).toEqual(['input', 'pmos']);
  expect(half.edges).toHaveLength(circuit.edges.length + 1);
});

describe('the same net in every solver', () => {
  test('the inverter inverts, and its dots carry the level', () => {
    const { nodes, edges } = drawInverter();
    expect(junctions({ nodes, edges })).toHaveLength(2);
    for (const value of [0, 1]) {
      const driven = nodes.map((n) => (n.id === 'in' ? { ...n, data: { ...n.data, value } } : n));
      const result = simulate(driven, edges);
      expect(result.map(({ id }) => id)).toEqual(nodes.map(({ id }) => id));
      expect(levels(result).out).toBe(1 - value);
      expect(junctions({ nodes: result, edges }).map(({ data }) => data.value)).toEqual([value, 1 - value]);
      expect(solveCircuit(driven, edges)).toEqual({ status: 'ok', logic_values: { in: value, out: 1 - value } });
    }
  });

  test('a divider with branches reads the voltages worked out by hand', () => {
    // 10 V over 1k, then two 2k in parallel (1k): 5 V in the middle, 5 mA in all.
    const { nodes, edges } = draw(
      [
        part('v', 'vsource', { param: 10 }),
        part('g', 'ground'),
        part('r1', 'resistor', { param: 1000 }),
        part('r2', 'resistor', { param: 2000 }),
        part('r3', 'resistor', { param: 2000 }),
      ],
      [
        [pin('v', 's:pos', 'source'), pin('r1', 's:a', 'source')],
        [pin('r1', 's:b', 'source'), pin('r2', 's:a', 'source')],
        [pin('r3', 's:a', 'source'), 1],
        [pin('r2', 's:b', 'source'), pin('g', 's:gnd', 'source')],
        [pin('r3', 's:b', 'source'), 4],
        [pin('v', 's:neg', 'source'), pin('g', 's:gnd', 'source')],
      ]
    );
    expect(junctions({ nodes, edges })).toHaveLength(2);
    const byId = Object.fromEntries(simulate(nodes, edges).map((n) => [n.id, n.data]));
    expect(byId.r3.voltages?.a).toBeCloseTo(5, 6);
    expect(byId.r1.current).toBeCloseTo(0.005, 8);
    expect(byId.r2.current).toBeCloseTo(0.0025, 8);
    const spice = generateSpiceNetlist(nodes, edges);
    const nets = (name: string): string[] => spice.split('\n').find((line) => line.endsWith(`; ${name}`))!.split(' ').slice(1, 3);
    expect(nets('r2')).toEqual(nets('r3'));
    expect(nets('r2')).toEqual([nets('r1')[1], '0']);
  });

  test('two drivers on one wire that disagree give X, not one of the two', () => {
    const nodes = [part('a', 'input', { value: 1 }), part('b', 'input', { value: 0 }), part('x', 'notGate'), part('o', 'output')];
    const { nodes: all, edges } = draw(nodes, [
      [pin('a', null, 'source'), pin('x', 'a', 'target')],
      [pin('b', null, 'source'), 0],
      [pin('o', null, 'target'), 0],
    ]);
    expect(levels(runSimulation(all, edges))).toMatchObject({ x: 'X', o: 'X' });
  });

  test('plain circuits reach the solvers untouched', () => {
    const { nodes, edges } = draw([part('a', 'input'), part('x', 'output')], [[pin('a', null, 'source'), pin('x', null, 'target')]]);
    expect(electricalEdges(nodes, edges)).toBe(edges);
    expect(electricalCircuit(nodes, edges).nodes).toBe(nodes);
  });
});

describe('routes', () => {
  const corners = (...args: Parameters<typeof routeWire>) => wireCorners(routeWire(...args));

  test('from a dot, a wire goes up or down first and then into the gate', () => {
    expect(corners({ x: 0, y: 0 }, { x: 80, y: -60, side: Position.Left })).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: -60 },
      { x: 80, y: -60 },
    ]);
    expect(corners({ x: 0, y: 0 }, { x: 80, y: 60, side: Position.Top })).toEqual([
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 60 },
    ]);
  });

  test('comes round to a terminal that faces away', () => {
    const path = corners({ x: 100, y: 0 }, { x: 0, y: 100, side: Position.Left });
    expect(path[0]).toEqual({ x: 100, y: 0 });
    expect(path[path.length - 2]).toEqual({ x: -20, y: 100 });
    expect(corners({ x: 0, y: 100, side: Position.Left }, { x: 100, y: 0 })).toEqual([...path].reverse());
  });

  test('cutting a wire does not move it', () => {
    const from = { x: 0, y: 0, side: Position.Right };
    const to = { x: 200, y: 100, side: Position.Left };
    const dot = { x: 100, y: 40 };
    expect(corners(from, to)).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 100 }]);
    expect(corners(from, dot)).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, dot]);
    expect(corners(dot, to)).toEqual([dot, { x: 100, y: 100 }, { x: 200, y: 100 }]);
  });

  test('finds the nearest wire, lines up with the start, and knows its ends', () => {
    const wires = [
      { edgeId: 'v', corners: [{ x: 0, y: 0 }, { x: 0, y: 100 }] },
      { edgeId: 'h', corners: [{ x: 50, y: 50 }, { x: 150, y: 50 }] },
    ];
    expect(nearestWire(wires, { x: 5, y: 45 }, 14)).toEqual({ edgeId: 'v', x: 0, y: 45 });
    expect(nearestWire(wires, { x: 5, y: 45 }, 14, { x: 200, y: 50 })).toEqual({ edgeId: 'v', x: 0, y: 50 });
    expect(nearestWire(wires, { x: 100, y: 58 }, 14)).toEqual({ edgeId: 'h', x: 100, y: 50 });
    expect(nearestWire(wires, { x: 3, y: 96 }, 14)).toMatchObject({ edgeId: 'v', end: 'target' });
    expect(nearestWire(wires, { x: 25, y: 30 }, 14)).toBeNull();
  });
});
