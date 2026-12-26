/**
 * @file sampleCircuits.test.tsx
 * @description Checks that every example is wired to terminals its parts really have
 * (ReactFlow silently drops a wire that names any other) and that the examples with a known answer
 * give it.
 */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from 'reactflow';
import { simulate } from '../../logic/simulation';
import type { DigiNode, SampleCircuit } from '../../types';
import { PART_TYPES } from '../../hooks/useNodeTypes';
import { SAMPLE_CIRCUITS } from './sampleCircuits';

/** The terminals a part draws. An unnamed one, such as a gate output, is null. */
function terminalsOf(node: DigiNode): { source: (string | null)[]; target: (string | null)[] } {
  const Part = PART_TYPES[node.type ?? ''] as React.ComponentType<Pick<DigiNode, 'id' | 'type' | 'data'>>;
  const view = renderToStaticMarkup(
    <ReactFlowProvider>
      <Part id={node.id} type={node.type} data={node.data} />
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

test('the dimmer changes the current through the LED, and the switch puts it out', () => {
  const { nodes, edges } = example('555-astable-multivibrator');
  const currentWith = (id: string, data: Partial<DigiNode['data']>): number => {
    const changed = nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, ...data } } : node));
    return Math.abs(simulate(changed, edges).find((node) => node.id === 'node-555-led')!.data.current ?? 0);
  };
  const [weak, strong] = [90, 10].map((percent) => currentWith('node-555-pot', { percent }));
  expect(weak).toBeGreaterThan(0.0001);
  expect(strong).toBeGreaterThan(3 * weak);
  expect(currentWith('node-555-sw', { closed: true })).toBeLessThan(1e-6);
});
