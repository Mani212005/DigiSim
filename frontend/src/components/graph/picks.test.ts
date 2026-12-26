/**
 * @file picks.test.ts
 * @description What a click on the canvas adds to the graph: once per wire, with a name that says where it is.
 */

import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { isOnNet, pickAt, pickCurrent, pickEverything, wirePicks } from './picks';

const part = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({ id, type, position: { x: 0, y: 0 }, data: { label: id, value: 0, ...data } });
const wire = (id: string, source: string, from: string | null, target: string, to: string | null): DigiEdge => ({ id, source, sourceHandle: from, target, targetHandle: to });

/** An NMOS, a PMOS and a 5 V source: nothing here has a line of its own. */
const circuit = {
  nodes: [part('N1', 'nmos'), part('P1', 'pmos'), part('V1', 'vsource', { param: 5, current: 0 })],
  edges: [
    wire('top', 'N1', 's:d', 'V1', 't:pos'),
    wire('gates', 'N1', 's:g', 'P1', 't:g'),
    wire('middle', 'N1', 's:s', 'P1', 't:s'),
    wire('low', 'P1', 's:d', 'V1', 't:neg'),
  ],
};

test('a wire is named after its supply, or else after the pin it starts on', () => {
  expect(pickAt('top', circuit, []).add?.label).toBe('V1 +');
  expect(pickAt('middle', circuit, []).add?.label).toBe('N1 source');
});

test('a wire that has a line does not get a second one, from whichever end it is asked', () => {
  const { add } = pickAt('middle', circuit, []);
  expect(pickAt({ nodeId: 'P1', handle: 't:s' }, circuit, [add!])).toEqual({ shownBy: add!.id });
});

test('the wire of an Input points at the line of that Input', () => {
  const { nodes, edges } = circuit;
  const driven = { nodes: [...nodes, part('A', 'input')], edges: [...edges, wire('in', 'A', null, 'N1', 't:g')] };
  expect(pickAt('gates', driven, [])).toEqual({ shownBy: 'A' });
});

test('a pin without a wire can be picked, and a wire that is gone cannot', () => {
  expect(pickAt({ nodeId: 'N1', handle: 's:b' }, circuit, []).add?.label).toBe('N1 bulk');
  expect(pickAt('gone', circuit, [])).toEqual({});
});

test('everything at once is every voltage and the current of the source', () => {
  expect(pickEverything(circuit).map(({ label }) => label)).toEqual(['V1 +', 'N1 gate', 'N1 source', 'V1 -', 'V1 current']);
  expect(pickCurrent(circuit.nodes[2])).toMatchObject({ nodeId: 'V1', what: 'current' });
});

test('the wires to measure leave out ground, and are named after the Output on them', () => {
  const measured = { nodes: [...circuit.nodes, part('Y', 'output'), part('G', 'ground')], edges: [...circuit.edges, wire('out', 'N1', 's:s', 'Y', null), wire('zero', 'V1', 's:neg', 'G', 't:gnd')] };
  const wires = wirePicks(measured);
  expect(wires.map(({ pick }) => pick.label)).toEqual(['V1 +', 'N1 gate', 'Y']);
  expect(wires.find(({ net }) => isOnNet(net, 'middle'))?.pick.nodeId).toBe('Y');
});
