/**
 * @file levels.test.ts
 * @description What a wire carries, in circuits solved as logic, as voltages and as switches.
 */

import { simulate } from '../../logic/simulation';
import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { circuitLevels, pinKey } from './levels';

const part = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({ id, type, position: { x: 0, y: 0 }, data: { label: id, value: 0, ...data } });
/** A wire between "part/handle" ends. */
const wire = (from: string, to: string): DigiEdge => {
  const [[source, sourceHandle = null], [target, targetHandle = null]] = [from, to].map((end) => end.split('/'));
  return { id: `${from}>${to}`, source, sourceHandle, target, targetHandle };
};
const levelsOf = (nodes: DigiNode[], edges: DigiEdge[]): Record<string, string> => {
  const { wires } = circuitLevels(simulate(nodes, edges), edges);
  return Object.fromEntries(Array.from(wires));
};
const FET = { techNode: '180nm' as const, width: 1.2, length: 0.18 };

test('an inverter: the input, both supplies and the output', () => {
  const nodes = [part('A', 'input', { value: 0 }), part('V', 'vdd', { param: 5 }), part('P', 'pmos', FET), part('N', 'nmos', FET), part('G', 'ground'), part('Y', 'output')];
  const edges = [wire('A', 'P/t:g'), wire('A', 'N/t:g'), wire('V/s:vdd', 'P/t:s'), wire('P/s:d', 'N/t:d'), wire('P/s:d', 'Y'), wire('N/s:s', 'G/t:gnd')];
  expect(levelsOf(nodes, edges)).toEqual({ 'A>P/t:g': 'low', 'A>N/t:g': 'low', 'V/s:vdd>P/t:s': 'high', 'P/s:d>N/t:d': 'high', 'P/s:d>Y': 'high', 'N/s:s>G/t:gnd': 'low' });
});

test('a voltage between the supply and ground is neither', () => {
  const nodes = [part('V', 'vdd', { param: 5 }), part('R1', 'resistor', { param: 1000 }), part('R2', 'resistor', { param: 1000 }), part('G', 'ground')];
  const edges = [wire('V/s:vdd', 'R1/t:a'), wire('R1/s:b', 'R2/t:a'), wire('R2/s:b', 'G/t:gnd')];
  expect(Object.values(levelsOf(nodes, edges))).toEqual(['high', 'voltage', 'low']);
});

test('the input of a gate shows its wire, not what the gate gives', () => {
  const nodes = [part('A', 'input', { value: 1 }), part('B', 'input', { value: 0 }), part('and', 'andGate'), part('Y', 'output')];
  const edges = [wire('A', 'and/a'), wire('B', 'and/b'), wire('and', 'Y')];
  const { pins } = circuitLevels(simulate(nodes, edges), edges);
  expect(pins.get(pinKey('and', 'a'))).toBe('high');
  expect(pins.get(pinKey('and', ''))).toBe('low');
});

test('a wire that nothing drives is open, and a pin without a wire is not listed', () => {
  const nodes = [part('and', 'andGate'), part('or', 'orGate')];
  const edges = [wire('and/a', 'or/a')];
  const { wires, pins } = circuitLevels(nodes, edges);
  expect(wires.get('and/a>or/a')).toBe('open');
  expect(pins.has(pinKey('and', 'b'))).toBe(false);
});

test('two that drive different levels are a conflict', () => {
  const nodes = [part('A', 'input', { value: 1 }), part('B', 'input', { value: 0 }), part('and', 'andGate')];
  expect(new Set(Object.values(levelsOf(nodes, [wire('A', 'and/a'), wire('B', 'and/a')])))).toEqual(new Set(['conflict']));
});

test('the wire of a gate that nothing drives is marked, where the circuit has no answer because of it', () => {
  const nodes = [part('V', 'vsource', { param: 5 }), part('N', 'nmos', FET), part('P', 'pmos', FET)];
  const edges = [wire('V/s:pos', 'N/t:d'), wire('N/s:g', 'P/t:g'), wire('N/s:s', 'P/t:s'), wire('P/s:d', 'V/t:neg')];
  expect(levelsOf(nodes, edges)).toEqual({ 'V/s:pos>N/t:d': 'high', 'N/s:g>P/t:g': 'undriven', 'N/s:s>P/t:s': 'open', 'P/s:d>V/t:neg': 'low' });
});
