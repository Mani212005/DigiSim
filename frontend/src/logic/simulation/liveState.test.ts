/**
 * @file liveState.test.ts
 * @description Tests that a running circuit does not count as an edited one.
 */

import type { DigiNode } from '../../types';
import { simulate } from '.';
import { textOf } from '../localWork';
import { keepRunning, withoutResults } from './liveState';
import { counter, flipFlopElement, part } from './flipFlops.fixture';

const { nodes, edges } = counter('clock');
const circuit = { nodes: [part('clock', 'clockSource', { param: 10 }), part('in', 'input', { value: 1 }), ...nodes], edges };
const change = (all: DigiNode[], id: string, data: object): DigiNode[] =>
  all.map((node) => (node.id === id ? { ...node, data: { ...node.data, ...data } } : node));

test('running changes nothing that was made, editing does', () => {
  const later = { ...circuit, nodes: simulate(circuit.nodes, edges, { seconds: 0.5, micros: 0.05 }) };
  expect(textOf(later)).toBe(textOf(circuit));
  expect(textOf({ ...circuit, nodes: change(later.nodes, 'clock', { param: 20 }) })).not.toBe(textOf(circuit));
  expect(textOf({ ...circuit, nodes: change(later.nodes, 'in', { value: 0 }) })).not.toBe(textOf(circuit));
});

test('undo brings back the drawing, not the time', () => {
  const now = change(change(circuit.nodes, 'lowQ', { value: 1 }), 'clock', { param: 20 });
  const shown = keepRunning(circuit, now).nodes;
  expect(shown.find(({ id }) => id === 'lowQ')!.data.value).toBe(1);
  expect(shown.find(({ id }) => id === 'clock')!.data.param).toBe(10);
  expect(keepRunning(circuit, []).nodes).toEqual(circuit.nodes);
});

test('a restart forgets what elements and gates hold, and leaves Inputs alone', () => {
  localStorage.setItem('customComponents', JSON.stringify([flipFlopElement()]));
  const element = part('f', 'customComponent', { subcircuitRef: 'flip-flop', value: { OUT: 1 }, memory: { Q: { value: 1 } } });
  const [input, gate, f] = withoutResults([part('in', 'input', { value: 1 }), part('g', 'nandGate', { value: 1 }), element]);
  expect(input.data.value).toBe(1);
  expect(gate.data.value).toBe(0);
  expect(f.data).toEqual({ label: 'f', subcircuitRef: 'flip-flop', value: {} });
});
