/**
 * @file clocks.test.ts
 * @description Tests that time goes from one change to the next without skipping any.
 */

import type { DigiNode } from '../../types';
import { simulate } from '.';
import { nextMoment, START, timersIn } from './clocks';
import type { Timers } from './clocks';
import { counter, part, wire } from './flipFlops.fixture';

const clock = (id: string, param: number) => part(id, 'clockSource', { param });
const board = part('board', 'hardware', { pinConfig: { D1: { mode: 'blink', hz: 2 }, D2: { mode: 'high' } } });

/** The moments after the start, as seconds on screen. */
const secondsOf = (timers: Timers, count: number): number[] => {
  let time = START;
  return Array.from({ length: count }, () => {
    time = nextMoment(time, timers).time;
    return Number(time.seconds.toFixed(3));
  });
};

test('the fastest clock does one cycle per second, whatever its frequency, and slower ones keep their ratio', () => {
  expect(secondsOf({ clocks: [10], pins: [] }, 4)).toEqual([0.5, 1, 1.5, 2]);
  expect(secondsOf({ clocks: [500], pins: [] }, 4)).toEqual([0.5, 1, 1.5, 2]);
  expect(secondsOf({ clocks: [10, 4], pins: [] }, 6)).toEqual([0.5, 1, 1.25, 1.5, 2, 2.5]);
});

test('board pins blink in real seconds, also next to a clock', () => {
  expect(secondsOf({ clocks: [], pins: [2] }, 3)).toEqual([0.25, 0.5, 0.75]);
  expect(secondsOf({ clocks: [10], pins: [2] }, 4)).toEqual([0.25, 0.5, 0.75, 1]);
});

test('nothing to wait for in a circuit without clocks', () => {
  expect(nextMoment(START, timersIn([part('a', 'input'), part('b', 'andGate')])).delay).toBe(Infinity);
});

test('clocks and pins inside elements count too', () => {
  const element = (id: string, nodes: object[]) => ({ id, name: id, category: '', pins: [], subcircuit: { nodes, edges: [] }, createdAt: '', updatedAt: '' });
  localStorage.setItem('customComponents', JSON.stringify([
    element('inner', [clock('c', 25), board]),
    element('outer', [part('x', 'customComponent', { subcircuitRef: 'inner' })]),
  ]));
  expect(timersIn([part('y', 'customComponent', { subcircuitRef: 'outer' }), clock('c', 10)])).toEqual({ clocks: [25, 10], pins: [2] });
});

test('a counter misses no edge in a thousand', () => {
  const { nodes, edges } = counter('clock/s:clk');
  let now = [clock('clock', 7), ...nodes];
  let time = START;
  const valuesOf = (all: DigiNode[], ids: string[]): number[] => ids.map((id) => Number(all.find((node) => node.id === id)!.data.value));
  const counts: number[] = [];
  for (let edge = 0; edge < 1000; edge++) {
    now = simulate(now, edges, time);
    const [level, low, high] = valuesOf(now, ['clock', 'lowQ', 'highQ']);
    expect(level).toBe(edge % 2 === 0 ? 1 : 0);
    if (level === 1) counts.push(low + 2 * high);
    time = nextMoment(time, timersIn(now)).time;
  }
  // The first pulse finds the flip-flops just placed.
  expect(counts.slice(2)).toEqual(counts.slice(1, -1).map((count) => (count + 1) % 4));
});

test('a clock drives transistors', () => {
  const nodes = [part('v', 'vdd', { param: 5 }), part('g', 'ground'), clock('c', 10), part('p', 'pmos'), part('n', 'nmos'), part('out', 'output')];
  const edges = [
    wire('v/s:vdd', 'p/t:s'), wire('c/s:clk', 'p/t:g'), wire('c/s:clk', 'n/t:g'), wire('n/s:s', 'g/t:gnd'), wire('p/s:d', 'out'), wire('n/s:d', 'out'),
  ];
  const outAt = (micros: number) => simulate(nodes, edges, { seconds: 0, micros }).find(({ id }) => id === 'out')!.data.value;
  expect([outAt(0), outAt(0.05), outAt(0.1)]).toEqual([0, 1, 0]);
});
