/**
 * @file incremental.test.ts
 * @description A session computes only what changed. These tests hold it to the answers of a complete
 * solve, over random circuits that are used, edited and run as on the canvas.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode, NodeData } from '../../types';
import { ELEMENT } from '../library/elements';
import { saveElements } from '../library/personalLibrary';
import { nextMoment, START, timersIn } from './clocks';
import { createSimulationSession, simulate } from './index';
import { solveFor } from './readings';

/** Deterministic PRNG (Mulberry32) so randomized equivalence runs are reproducible. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mkPart = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, value: 0, ...data },
});

const mkWire = (from: string, to: string): DigiEdge => {
  const [source, sh] = from.split('/');
  const [target, th] = to.split('/');
  const rawGateHandle = /^g/.test(target);
  return {
    id: `${from}>${to}`,
    source,
    sourceHandle: sh ? `s:${sh}` : null,
    target,
    targetHandle: th ? (rawGateHandle ? th : `t:${th}`) : null,
  };
};

const mkPin = (id: string, type: 'INPUT' | 'OUTPUT' | 'BIDIRECTIONAL') => ({
  id,
  label: id,
  type,
  side: 'LEFT' as const,
});

const mkElement = (
  id: string,
  nodes: DigiNode[],
  edges: DigiEdge[],
  pins: CustomComponentDefinition['pins']
): CustomComponentDefinition => ({
  id,
  name: id,
  category: 'My Library',
  pins,
  subcircuit: { nodes, edges },
  createdAt: '',
  updatedAt: '',
});

const mkCell = (id: string, ref: string): DigiNode =>
  mkPart(id, ELEMENT, { value: {}, subcircuitRef: ref });

/** Terminals per part type for full-spectrum randomized circuit generation. */
const TERMINALS: Record<string, string[]> = {
  input: [''],
  output: [''],
  vdd: ['vdd'],
  vsource: ['pos', 'neg'],
  ground: ['gnd'],
  nmos: ['d', 'g', 's', 'b'],
  pmos: ['d', 'g', 's', 'b'],
  port: ['port'],
  resistor: ['a', 'b'],
  potentiometer: ['a', 'b'],
  analogSwitch: ['a', 'b'],
  led: ['anode', 'cathode'],
  capacitor: ['a', 'b'],
  clockSource: ['out'],
  junction: ['dot'],
  hardware: ['GND', '5V', 'D1'],
  customComponent: [],
};

const BOARD_PINS = [
  { name: 'GND', role: 'ground' as const, side: 'left' as const },
  { name: '5V', role: 'power' as const, side: 'left' as const },
  { name: 'D1', role: 'digital' as const, side: 'right' as const },
];

const FET = { techNode: '180nm' as const, width: 1.2, length: 0.18 };

/** Generate a random circuit drawn from the requested part set and custom element definitions. */
function randomCircuit(
  rand: () => number,
  size: number,
  types: readonly string[],
  refs: readonly CustomComponentDefinition[]
): { nodes: DigiNode[]; edges: DigiEdge[] } {
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(rand() * items.length)];
  const nodes: DigiNode[] = Array.from({ length: size }, (_, i) => {
    const t = pick(types);
    const id = `${t.endsWith('Gate') ? 'g' : 'n'}${i}`;
    if (t === ELEMENT) return mkCell(id, pick(refs).id);
    const extra: Partial<NodeData> = {
      value: t === 'input' ? Math.round(rand()) : 0,
      ...(t === 'vdd' ? { label: pick(['VDD', 'VDD', 'VCC']) } : {}),
      ...(t === 'vdd' || t === 'vsource'
        ? { param: 5 }
        : t === 'clockSource'
          ? { param: pick([1, 2, 5]) }
          : { param: pick([100, 1000]) }),
      ...(t === 'nmos' || t === 'pmos' ? FET : {}),
      closed: rand() < 0.5,
      percent: 30,
      ...(t === 'hardware'
        ? {
            pins: BOARD_PINS,
            pinConfig: {
              D1: { mode: pick(['blink', 'high', 'pwm'] as const), duty: 40, hz: 1 },
            },
          }
        : {}),
    };
    return mkPart(id, t, extra);
  });

  const endsOf = (node: DigiNode): [string, 'in' | 'out' | 'both'][] => {
    const t = node.type ?? '';
    if (t === 'input') return [['', 'out']];
    if (t === 'output') return [['', 'in']];
    if (t.endsWith('Gate')) {
      return [['', 'out'], ['a', 'in'], ...(t === 'notGate' ? [] : ([['b', 'in']] as [string, 'in'][]))];
    }
    if (t === ELEMENT) {
      const def = refs.find((x) => x.id === node.data.subcircuitRef);
      return (def?.pins ?? []).map((p) => [p.id, p.type === 'INPUT' ? 'in' : p.type === 'OUTPUT' ? 'out' : 'both']);
    }
    return (TERMINALS[t] ?? []).map((term) => [term, 'both']);
  };

  const edges: DigiEdge[] = [];
  for (let k = 0; k < size * 1.6; k++) {
    const a = pick(nodes);
    const b = pick(nodes);
    if (a === b) continue;
    const endA = endsOf(a);
    const endB = endsOf(b);
    if (endA.length === 0 || endB.length === 0) continue;
    const A = pick(endA);
    const B = pick(endB);
    if (A[1] === 'in' || B[1] === 'out') continue;
    const isGateTarget = b.type?.endsWith('Gate') ?? false;
    edges.push({
      id: `e${k}`,
      source: a.id,
      sourceHandle: A[0] ? `s:${A[0]}` : null,
      target: b.id,
      targetHandle: B[0] ? (isGateTarget ? B[0] : `t:${B[0]}`) : null,
    });
  }
  return { nodes, edges };
}

const GATES = ['andGate', 'orGate', 'notGate', 'nandGate', 'norGate', 'xorGate'];
const PARTS: Record<string, string[]> = {
  logic: ['input', 'input', 'output', 'junction', ...GATES],
  clocks: ['input', 'output', 'junction', 'clockSource', ...GATES, ELEMENT],
  transistors: ['input', 'output', 'output', 'junction', 'nmos', 'pmos', 'vdd', 'ground', 'notGate', 'norGate'],
  elements: ['input', 'input', 'output', 'junction', 'notGate', 'norGate', ELEMENT, ELEMENT, 'vdd', 'ground', 'nmos'],
  analog: [
    ...['vsource', 'vdd', 'ground', 'ground', 'resistor', 'resistor', 'led', 'analogSwitch', 'potentiometer'],
    ...['junction', 'nmos', 'hardware', ELEMENT],
  ],
  all: [
    ...['input', 'output', 'junction', ...GATES, 'nmos', 'pmos', 'vdd', 'vsource', 'ground', 'resistor', 'led'],
    ...['analogSwitch', 'capacitor', 'clockSource', 'hardware', ELEMENT],
  ],
};
const PARTS_INSIDE: Record<string, string[]> = {
  clocks: ['input', 'input', 'output', 'clockSource', 'norGate', 'notGate', 'nandGate'],
  analog: ['input', 'output', 'vdd', 'ground', 'port', 'resistor', 'nmos', 'notGate'],
  all: ['input', 'output', 'vdd', 'ground', 'port', 'resistor', 'nmos', 'notGate'],
};
const PLAIN_PARTS_INSIDE = ['input', 'input', 'output', 'vdd', 'ground', 'nmos', 'pmos', 'norGate', 'notGate', 'nandGate'];
const CIRCUITS = 500;

/** Put three random elements in the library. The last may contain the others. */
function randomElements(rand: () => number, types: string[]): CustomComponentDefinition[] {
  const elements: CustomComponentDefinition[] = [];
  for (let nth = 0; nth < 3; nth++) {
    const { nodes, edges } = randomCircuit(rand, 7, nth === 2 ? [...types, ELEMENT] : types, elements);
    const pins = nodes
      .filter(({ type = '' }) => ['input', 'output', 'vdd', 'ground', 'port'].includes(type) && rand() < 0.8)
      .map(({ id, type }) => mkPin(id, type === 'output' ? 'OUTPUT' : type === 'port' ? 'BIDIRECTIONAL' : 'INPUT'));
    elements.push(mkElement(`el${nth}`, nodes, edges, pins));
  }
  saveElements(elements);
  return elements;
}

/** What a user does to one part: flip an Input, close a switch, change a resistor. */
const use = ({ type, data }: DigiNode): NodeData => {
  if (type === 'input') return { ...data, value: data.value === 1 ? 0 : 1 };
  if (type === 'analogSwitch') return { ...data, closed: !data.closed };
  if (type === 'resistor') return { ...data, param: Number(data.param) + 50 };
  return data;
};

const BUFFER = mkElement(
  'buffer',
  [
    mkPart('in', 'input', { value: 0 }),
    mkPart('gn1', 'notGate'),
    mkPart('gn2', 'notGate'),
    mkPart('out', 'output'),
  ],
  [mkWire('in', 'gn1/a'), mkWire('gn1', 'gn2/a'), mkWire('gn2', 'out')],
  [mkPin('in', 'INPUT'), mkPin('out', 'OUTPUT')]
);

beforeEach(() => localStorage.clear());

describe('a session', () => {
  test.each(Object.keys(PARTS))('gives the answers of a complete solve: %s', (name) => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= CIRCUITS; seed++) {
      const rand = mulberry32(seed * 7919);
      const elements = randomElements(rand, PARTS_INSIDE[name] ?? PLAIN_PARTS_INSIDE);
      const { nodes, edges } = randomCircuit(rand, 4 + Math.floor(rand() * 14), PARTS[name], elements);
      const timers = timersIn(nodes);
      const solve = createSimulationSession();
      const earlier = [nodes];
      let time = START;
      let now = nodes;
      for (let step = 0; step < 12; step++) {
        const result = solve(now, edges, time);
        if (JSON.stringify(result) !== JSON.stringify(simulate(now, edges, time))) {
          wrong.push(`${name}, circuit ${seed}, step ${step}`);
          break;
        }
        const chance = rand();
        const nth = Math.floor(rand() * nodes.length);
        // Mostly the canvas takes the result and something happens. Sometimes an edit was faster, or is undone.
        if (chance > 0.1) now = result;
        if (chance > 0.9) now = earlier[Math.floor(rand() * earlier.length)];
        else if (chance > 0.6) now = now.map((node, index) => (index === nth ? { ...node, data: use(node) } : node));
        else if (chance > 0.3) time = nextMoment(time, timers).time;
        earlier.push(now);
      }
    }
    expect(wrong).toEqual([]);
  }, 60000);

  test('keeps every part it did not change as the same object, and all of them while dragging', () => {
    saveElements([BUFFER]);
    // 100 circuits of 5 parts each
    const nodes: DigiNode[] = [];
    const edges: DigiEdge[] = [];
    for (let i = 0; i < 100; i++) {
      nodes.push(
        { id: `in_${i}`, type: 'input', position: { x: 0, y: i * 100 }, data: { label: `A${i}`, value: 0 } },
        { id: `g1_${i}`, type: 'notGate', position: { x: 100, y: i * 100 }, data: { label: `G1_${i}`, value: 0 } },
        { id: `g2_${i}`, type: 'andGate', position: { x: 200, y: i * 100 }, data: { label: `G2_${i}`, value: 0 } },
        { id: `cc_${i}`, type: ELEMENT, position: { x: 300, y: i * 100 }, data: { label: `C${i}`, value: {}, subcircuitRef: 'buffer' } },
        { id: `out_${i}`, type: 'output', position: { x: 400, y: i * 100 }, data: { label: `Y${i}`, value: 0 } }
      );
      edges.push(
        { id: `e1_${i}`, source: `in_${i}`, target: `g1_${i}` },
        { id: `e2_${i}`, source: `g1_${i}`, target: `g2_${i}`, targetHandle: 'a' },
        { id: `e3_${i}`, source: `g1_${i}`, target: `g2_${i}`, targetHandle: 'b' },
        { id: `e4_${i}`, source: `g2_${i}`, target: `cc_${i}`, targetHandle: 't:in' },
        { id: `e5_${i}`, source: `cc_${i}`, sourceHandle: 's:out', target: `out_${i}` }
      );
    }

    const session = createSimulationSession();
    const settled = session(session(nodes, edges), edges);

    const dragged = settled.map((n, idx) =>
      idx === 0 ? { ...n, position: { x: n.position.x + 50, y: n.position.y + 20 } } : n
    );
    expect(session(dragged, edges)).toBe(dragged);

    const flippedInput = dragged.map((n) =>
      n.id === 'in_0' ? { ...n, data: { ...n.data, value: 1 } } : n
    );
    const afterFlip = session(flippedInput, edges);
    expect(afterFlip.find((n) => n.id === 'out_0')?.data.value).toBe(0);
    for (let idx = 5; idx < afterFlip.length; idx++) {
      expect(afterFlip[idx]).toBe(flippedInput[idx]);
    }
  });

  test('computes only what the change can reach', () => {
    const nodes: DigiNode[] = [
      { id: 'inA', type: 'input', position: { x: 0, y: 0 }, data: { label: 'A', value: 0 } },
      { id: 'a1', type: 'notGate', position: { x: 100, y: 0 }, data: { label: 'A1', value: 0 } },
      { id: 'a2', type: 'notGate', position: { x: 200, y: 0 }, data: { label: 'A2', value: 0 } },
      { id: 'a3', type: 'notGate', position: { x: 300, y: 0 }, data: { label: 'A3', value: 0 } },
      { id: 'inB', type: 'input', position: { x: 0, y: 200 }, data: { label: 'B', value: 0 } },
      { id: 'b1', type: 'notGate', position: { x: 100, y: 200 }, data: { label: 'B1', value: 0 } },
      { id: 'merge', type: 'xorGate', position: { x: 400, y: 100 }, data: { label: 'M', value: 0 } },
      { id: 'out', type: 'output', position: { x: 520, y: 100 }, data: { label: 'Y', value: 0 } },
    ];
    const edges: DigiEdge[] = [
      { id: 'e1', source: 'inA', target: 'a1' },
      { id: 'e2', source: 'a1', target: 'a2' },
      { id: 'e3', source: 'a2', target: 'a3' },
      { id: 'e4', source: 'a3', target: 'merge', targetHandle: 'a' },
      { id: 'e5', source: 'inB', target: 'b1' },
      { id: 'e6', source: 'b1', target: 'merge', targetHandle: 'b' },
      { id: 'e7', source: 'merge', target: 'out' },
    ];

    const session = createSimulationSession();
    const settled = session(session(nodes, edges), edges);
    const flipB = settled.map((n) => (n.id === 'inB' ? { ...n, data: { ...n.data, value: 1 } } : n));
    const after = session(flipB, edges);

    for (const untouchedId of ['inA', 'a1', 'a2', 'a3']) {
      expect(after.find((n) => n.id === untouchedId)).toBe(flipB.find((n) => n.id === untouchedId));
    }
    expect(after.find((n) => n.id === 'out')?.data.value).toBe(1);
  });

  test('computes a ring that never settles again when its input changes', () => {
    const edges = [mkWire('g1', 'g0/b'), mkWire('a', 'g1/b'), mkWire('g0', 'g1/a')];
    const solve = createSimulationSession();
    let now = [mkPart('g0', 'xorGate'), mkPart('g1', 'xorGate'), mkPart('a', 'input', { value: 1 })];
    for (let nth = 0; nth < 4; nth++) now = solve(now, edges);
    now = now.map((node) => (node.id === 'a' ? { ...node, data: { ...node.data, value: 0 } } : node));
    expect(solve(now, edges)).toEqual(simulate(now, edges));
  });

  test('is not disturbed by a truth table that is solved in between', () => {
    const nodes = [mkPart('a', 'input'), mkPart('g', 'notGate'), mkPart('o', 'output')];
    const edges = [mkWire('a', 'g/a'), mkWire('g', 'o')];
    const solve = createSimulationSession();
    const settled = solve(solve(nodes, edges), edges);
    expect(solveFor({ nodes: settled, edges }, new Map([['a', 1]])).get('o')).toEqual({ kind: 'level', level: 0 });
    const dragged = settled.map((node) => ({ ...node, position: { x: 40, y: 20 } }));
    expect(solve(dragged, edges)).toBe(dragged);
  });
});
