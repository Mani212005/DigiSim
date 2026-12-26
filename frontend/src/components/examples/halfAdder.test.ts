/**
 * @file halfAdder.test.ts
 * @description The first circuit adds, and nothing is wrong with it.
 */

import { electricalCircuit } from '../../logic/wiring/nets';
import { simulate } from '../../logic/simulation';
import { detectCircuitIssues } from '../hud/problems';
import { HALF_ADDER } from './halfAdder';

test('it adds two bits', () => {
  for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
    const values: Record<string, number> = { 'half-a': a, 'half-b': b };
    const driven = HALF_ADDER.nodes.map((node) => (node.id in values ? { ...node, data: { ...node.data, value: values[node.id] as 0 | 1 } } : node));
    const { nodes, edges } = electricalCircuit(driven, HALF_ADDER.edges);
    const result = Object.fromEntries(simulate(nodes, edges).map(({ id, data }) => [id, data.value]));
    expect({ sum: result['half-sum'], carry: result['half-carry'] }).toEqual({ sum: a ^ b, carry: a & b });
  }
});

test('it has no problems', () => {
  expect(detectCircuitIssues(HALF_ADDER.nodes, HALF_ADDER.edges)).toEqual([]);
});
