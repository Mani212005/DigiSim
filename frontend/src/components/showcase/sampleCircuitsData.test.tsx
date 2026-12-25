/**
 * @file sampleCircuitsData.test.tsx
 * @description Checks that every gallery example is wired to terminals its parts really have
 * (ReactFlow silently drops a wire that names any other) and that the examples with a known answer
 * give it.
 */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from 'reactflow';
import { simulate } from '../../logic/simulation';
import type { AnalogNodeProps, DigiNode, SampleCircuit } from '../../types';
import AndGateNode from '../../nodes/AndGateNode';
import {
  AnalogSwitchNode,
  GroundNode,
  LedNode,
  PotentiometerNode,
  ResistorNode,
  VSourceNode,
} from '../../nodes/AnalogNodes';
import InputNode from '../../nodes/InputNode';
import NotGateNode from '../../nodes/NotGateNode';
import OrGateNode from '../../nodes/OrGateNode';
import OutputNode from '../../nodes/OutputNode';
import XorGateNode from '../../nodes/XorGateNode';
import NmosNode from '../nodes/NmosNode';
import PmosNode from '../nodes/PmosNode';
import { SAMPLE_CIRCUITS } from './sampleCircuitsData';

const NODE_TYPES: Record<string, React.ComponentType<AnalogNodeProps>> = {
  input: InputNode,
  output: OutputNode,
  andGate: AndGateNode,
  orGate: OrGateNode,
  xorGate: XorGateNode,
  notGate: NotGateNode,
  vsource: VSourceNode,
  ground: GroundNode,
  resistor: ResistorNode,
  potentiometer: PotentiometerNode,
  analogSwitch: AnalogSwitchNode,
  led: LedNode,
  nmos: NmosNode,
  pmos: PmosNode,
};

/** The terminals a part draws. An unnamed one, such as a gate output, is null. */
function terminalsOf(node: DigiNode): { source: (string | null)[]; target: (string | null)[] } {
  const Part = NODE_TYPES[node.type ?? ''];
  const view = renderToStaticMarkup(
    <ReactFlowProvider>
      <Part id={node.id} data={node.data} updateNodeData={jest.fn()} />
    </ReactFlowProvider>
  );
  const handles = view.match(/<div[^>]*react-flow__handle[^>]*>/g) ?? [];
  const named = (kind: string) =>
    handles
      .filter((handle) => new RegExp(`class="[^"]*\\b${kind}\\b`).test(handle))
      .map((handle) => /data-handleid="([^"]*)"/.exec(handle)?.[1] ?? null);
  return { source: named('source'), target: named('target') };
}

const example = (id: string): SampleCircuit => SAMPLE_CIRCUITS.find((circuit) => circuit.id === id)!;

/** Logic levels of an example's outputs for the given input levels. */
function outputsFor(circuit: SampleCircuit, inputs: Record<string, number>): Record<string, unknown> {
  const nodes = circuit.nodes.map((node) =>
    node.id in inputs ? { ...node, data: { ...node.data, value: inputs[node.id] } } : node
  );
  return Object.fromEntries(
    simulate(nodes, circuit.edges)
      .filter(({ type }) => type === 'output')
      .map(({ id, data }) => [id, data.value])
  );
}

describe.each(SAMPLE_CIRCUITS.map((circuit) => [circuit.title, circuit] as const))('%s', (_title, circuit) => {
  test('every wire ends on a terminal its part has', () => {
    const terminals = new Map(circuit.nodes.map((node) => [node.id, terminalsOf(node)]));
    const loose = circuit.edges.filter(
      ({ source, target, sourceHandle, targetHandle }) =>
        !terminals.get(source)?.source.includes(sourceHandle ?? null) ||
        !terminals.get(target)?.target.includes(targetHandle ?? null)
    );
    expect(loose.map(({ id }) => id)).toEqual([]);
  });

  test('no gate input has two wires', () => {
    const ends = circuit.edges
      .filter(({ target }) => circuit.nodes.find(({ id }) => id === target)?.type?.endsWith('Gate'))
      .map(({ target, targetHandle }) => `${target}/${targetHandle ?? ''}`);
    expect(ends).toEqual(Array.from(new Set(ends)));
  });

  test('every supply has both ends wired', () => {
    const wired = circuit.edges.flatMap((e) => [`${e.source}/${e.sourceHandle}`, `${e.target}/${e.targetHandle}`]);
    for (const { id } of circuit.nodes.filter(({ type }) => type === 'vsource')) {
      expect(wired).toContain(`${id}/s:pos`);
      expect(wired).toContain(`${id}/s:neg`);
    }
  });

  test('the card counts the parts and wires that are there', () => {
    expect(circuit.stats).toMatchObject({ nodes: circuit.nodes.length, edges: circuit.edges.length });
  });
});

test('the inverter inverts', () => {
  expect(outputsFor(example('cmos-inverter-180nm'), { 'inv-in': 0 })).toEqual({ 'inv-out': 1 });
  expect(outputsFor(example('cmos-inverter-180nm'), { 'inv-in': 1 })).toEqual({ 'inv-out': 0 });
});

test('the adder adds', () => {
  const adder = example('4bit-ripple-adder');
  for (let a = 0; a < 4; a++) {
    for (let b = 0; b < 4; b++) {
      const bits = { 'fa-a0': a & 1, 'fa-a1': a >> 1, 'fa-b0': b & 1, 'fa-b1': b >> 1 };
      const out = outputsFor(adder, bits) as Record<string, number>;
      expect({ a, b, sum: out['fa-sum0'] + 2 * out['fa-sum1'] + 4 * out['fa-cout'] }).toEqual({ a, b, sum: a + b });
    }
  }
});

/** An all-analog example's parts by id, after a solve. */
function solved(id: string): Record<string, DigiNode['data']> {
  const { nodes, edges } = example(id);
  return Object.fromEntries(simulate(nodes, edges).map(({ id: nodeId, data }) => [nodeId, data]));
}

test.each(['nmos-diff-pair-amp', '555-astable-multivibrator', 'lc-bandpass-filter'])(
  '%s is solved without a warning',
  (id) => {
    expect(Object.values(solved(id)).filter(({ simWarning }) => simWarning)).toEqual([]);
  }
);

test('the differential pair splits its tail current evenly', () => {
  const parts = solved('nmos-diff-pair-amp');
  const [left, right, tail] = ['diff-rd1', 'diff-rd2', 'diff-rtail'].map((id) => Math.abs(parts[id].current ?? 0));
  expect(left).toBeGreaterThan(0);
  expect(right).toBeCloseTo(left, 9);
  expect(left + right).toBeCloseTo(tail, 5);
});

test('the filter example gives the current worked out by hand', () => {
  // 1 V over 50 + (500 parallel 45) + 50 ohms
  const amps = 1 / (100 + (500 * 45) / 545);
  expect(Math.abs(solved('lc-bandpass-filter')['rf-rl'].current ?? 0)).toBeCloseTo(amps, 5);
});
