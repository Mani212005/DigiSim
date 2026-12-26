/**
 * @file flipFlops.test.ts
 * @description Tests that a clock edge reaches every flip-flop before any of them changes, in
 * whatever order the parts were placed.
 */

import type { DigiNode, ProjectState } from '../../types';
import { readingsDiffer, simulate } from '.';
import { counter, flipFlopElement, part, wire } from './flipFlops.fixture';

/** Numbers from 0 to 1 that are the same in every run. */
const numbers = (seed: number) => (): number => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

const shuffled = (nodes: DigiNode[], seed: number): DigiNode[] => {
  const next = numbers(seed * 77);
  return nodes.map((node) => ({ node, at: next() })).sort((a, b) => a.at - b.at).map(({ node }) => node);
};

/** Solve as the canvas does: until nothing changes any more. */
function settled({ nodes, edges }: ProjectState, runs = 20): DigiNode[] {
  if (runs === 0) throw new Error('never settles');
  const next = simulate(nodes, edges);
  const isSettled = next.every((node, nth) => !readingsDiffer(nodes[nth].data, node.data));
  return isSettled ? next : settled({ nodes: next, edges }, runs - 1);
}

const set = (nodes: DigiNode[], id: string, value: 0 | 1): DigiNode[] =>
  nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, value } } : node));
const valueOf = (nodes: DigiNode[], id: string): unknown => nodes.find((node) => node.id === id)!.data.value;

const ORDERS = Array.from({ length: 60 }, (_, nth) => nth + 1);

test('a counter made of gates counts every pulse, whatever the order of its parts', () => {
  const { nodes, edges } = counter('clock');
  const wrong = ORDERS.filter((seed) => {
    let now = settled({ nodes: shuffled([part('clock', 'input'), ...nodes], seed), edges });
    const counted: number[] = [];
    for (let pulse = 0; pulse < 9; pulse++) {
      now = settled({ nodes: set(now, 'clock', 1), edges });
      counted.push(Number(valueOf(now, 'lowQ')) + 2 * Number(valueOf(now, 'highQ')));
      now = settled({ nodes: set(now, 'clock', 0), edges });
    }
    return counted.some((count, nth) => nth > 0 && count !== (counted[nth - 1] + 1) % 4);
  });
  expect(wrong).toEqual([]);
});

test('elements on one clock hand their bit on one at a time', () => {
  localStorage.setItem('customComponents', JSON.stringify([flipFlopElement()]));
  const names = ['one', 'two', 'three'];
  const edges = names.flatMap((name, nth) => [
    wire('clock', `${name}/t:CLK`),
    wire(nth === 0 ? 'data' : `${names[nth - 1]}/s:OUT`, `${name}/t:D`),
    wire(`${name}/s:OUT`, `out${name}`),
  ]);
  const nodes = [
    part('clock', 'input'),
    part('data', 'input'),
    ...names.map((name) => part(name, 'customComponent', { value: {}, subcircuitRef: 'flip-flop' })),
    ...names.map((name) => part(`out${name}`, 'output')),
  ];
  for (const seed of ORDERS.slice(0, 30)) {
    let now = settled({ nodes: shuffled(nodes, seed), edges });
    const pulse = (data: 0 | 1): string => {
      now = settled({ nodes: set(now, 'data', data), edges });
      now = settled({ nodes: set(now, 'clock', 1), edges });
      const shown = names.map((name) => valueOf(now, `out${name}`)).join('');
      now = settled({ nodes: set(now, 'clock', 0), edges });
      return shown;
    };
    for (let nth = 0; nth < 3; nth++) pulse(0);
    expect([1, 0, 0, 1].map((data) => pulse(data as 0 | 1))).toEqual(['100', '010', '001', '100']);
  }
});

test('a ring of inverters never settles, but solving it again changes nothing', () => {
  for (const seed of ORDERS) {
    const next = numbers(seed);
    const size = 3 + 2 * Math.floor(next() * 4);
    const ring = Array.from({ length: size }, (_, nth) => part(`g${nth}`, 'notGate'));
    const taps = Array.from({ length: Math.floor(next() * 6) }, (_, nth) => part(`o${nth}`, 'output'));
    const edges = [
      ...ring.map(({ id }, nth) => wire(id, `g${(nth + 1) % size}/a`)),
      ...taps.map(({ id }) => wire(`g${Math.floor(next() * size)}`, id)),
    ];
    const once = simulate(shuffled([...ring, ...taps], seed), edges);
    const twice = simulate(once, edges);
    const thrice = simulate(twice, edges);
    expect(thrice.filter((node, nth) => readingsDiffer(twice[nth].data, node.data))).toEqual([]);
  }
});

test('a ring next to a counter does not make it count wrong', () => {
  const ring = [part('r1', 'notGate'), part('r2', 'notGate'), part('r3', 'notGate')];
  const { nodes, edges } = counter('clock');
  const all = [...edges, wire('r1', 'r2/a'), wire('r2', 'r3/a'), wire('r3', 'r1/a')];
  for (const seed of ORDERS.slice(0, 20)) {
    let now = settled({ nodes: shuffled([part('clock', 'input'), ...ring, ...nodes], seed), edges: all });
    const counted: number[] = [];
    for (let pulse = 0; pulse < 6; pulse++) {
      now = settled({ nodes: set(now, 'clock', 1), edges: all });
      counted.push(Number(valueOf(now, 'lowQ')) + 2 * Number(valueOf(now, 'highQ')));
      now = settled({ nodes: set(now, 'clock', 0), edges: all });
    }
    expect(counted.slice(1)).toEqual(counted.slice(0, -1).map((count) => (count + 1) % 4));
  }
});
