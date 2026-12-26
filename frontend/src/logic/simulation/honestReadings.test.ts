/**
 * @file honestReadings.test.ts
 * @description Holds the canvas to what a real circuit does where a level or a number is easily made up:
 * sources at 0 V and in between, and transistors whose gate is connected to nothing that drives it.
 * The canvas and a sweep have to agree.
 */

import type { DigiEdge, DigiNode, ProjectState, Reading } from '../../types';
import { levelOfVolts } from '../wiring/highVolts';
import { part, wire } from './flipFlops.fixture';
import { simulate } from './index';
import { pinsOnWire, readPin, readWire } from './readings';
import { solveCircuit } from './solveReport';
import { sweep } from './sweep';
import type { SweepRequest } from './sweep';

const NMOS = { techNode: '180nm', width: 1.2, length: 0.18 };
const PMOS = { techNode: '180nm', width: 2.4, length: 0.18 };
const battery = (id: string, volts: number): DigiNode => part(id, 'vsource', { param: volts });

/** Set a source, solve, and read a wire as the canvas shows it. */
function readAt({ nodes, edges }: ProjectState, source: string, volts: number, nodeId: string, handle: string | null = null): Reading {
  const solved = simulate(nodes.map((node) => (node.id === source ? { ...node, data: { ...node.data, param: volts } } : node)), edges);
  return readWire(solved, edges, pinsOnWire(solved, edges, { nodeId, handle }));
}

/** An inverter on a 5 V source, with a source VIN on both gates and an Output. */
const inverter: ProjectState = {
  nodes: [battery('VDD', 5), battery('VIN', 0), part('GND', 'ground'), part('p', 'pmos', PMOS), part('n', 'nmos', NMOS), part('OUT', 'output')],
  edges: [
    wire('VDD/s:neg', 'GND/t:gnd'), wire('VIN/s:neg', 'GND/t:gnd'), wire('VDD/s:pos', 'p/t:s'), wire('p/s:d', 'n/t:d'),
    wire('n/s:s', 'GND/t:gnd'), wire('VIN/s:pos', 'p/t:g'), wire('VIN/s:pos', 'n/t:g'), wire('p/s:d', 'OUT'),
  ],
};

describe('a voltage source', () => {
  test('at 0 V is a 0, and at the supply a 1', () => {
    expect([readAt(inverter, 'VIN', 0, 'VIN', 's:pos'), readAt(inverter, 'VIN', 0, 'OUT')]).toEqual([{ kind: 'level', level: 0 }, { kind: 'level', level: 1 }]);
    expect([readAt(inverter, 'VIN', 5, 'VIN', 's:pos'), readAt(inverter, 'VIN', 5, 'OUT')]).toEqual([{ kind: 'level', level: 1 }, { kind: 'level', level: 0 }]);
  });

  test('in between shows its volts, and so does what it drives', () => {
    expect(readAt(inverter, 'VIN', 2.5, 'VIN', 's:pos')).toEqual({ kind: 'voltage', volts: 2.5 });
    expect(readAt(inverter, 'VIN', 2.5, 'OUT')).toEqual({ kind: 'voltage', volts: expect.closeTo(0.8213, 3) });
  });

  test('is never a 1 for a gate when it is in between', () => {
    const gate: ProjectState = {
      nodes: [part('VDD', 'vdd', { label: 'VDD', param: 5 }), battery('VIN', 0), part('GND', 'ground'), part('g', 'notGate'), part('OUT', 'output')],
      edges: [wire('VIN/s:neg', 'GND/t:gnd'), wire('VIN/s:pos', 'g/a'), wire('g', 'OUT')],
    };
    const outAt = (volts: number): Reading => readAt(gate, 'VIN', volts, 'OUT');
    expect([0, 1.4, 3.6, 5].map(outAt)).toEqual([1, 1, 0, 0].map((level) => ({ kind: 'level', level })));
    expect(outAt(2.5)).toMatchObject({ kind: 'unknown' });
    expect(readAt(gate, 'VIN', 2.5, 'g', 'a')).toEqual({ kind: 'voltage', volts: 2.5 });
  });

  test('is measured against the supply of its own circuit', () => {
    const at = (volts: number, name: string): ProjectState => ({
      nodes: inverter.nodes.map((node) => ({ ...node, id: `${name}${node.id}`, data: { ...node.data, param: ['VDD', 'VIN'].includes(node.id) ? volts : undefined } })),
      edges: inverter.edges.map((edge) => ({ ...edge, id: `${name}${edge.id}`, source: `${name}${edge.source}`, target: `${name}${edge.target}` })),
    });
    const [low, high] = [at(1.8, 'low'), at(5, 'high')];
    const solved = simulate([...low.nodes, ...high.nodes], [...low.edges, ...high.edges]);
    expect(solved.filter(({ type }) => type === 'output').map((node) => readPin(node))).toEqual([{ kind: 'level', level: 0 }, { kind: 'level', level: 0 }]);
  });

  test('reads the same on the canvas as in a sweep', () => {
    const request: SweepRequest = { sourceId: 'VIN', measure: { nodeId: 'OUT', what: { handle: null } } };
    const result = sweep(inverter, request);
    if (result.kind === 'refused') throw new Error(result.reason);
    const some = result.points.filter((_, nth) => nth % 10 === 0);
    // Where the canvas has a level instead of volts, it has to be the level of the volts in the sweep.
    const expected = some.map(({ volts, value }): Reading =>
      [0, 5].includes(volts) ? { kind: 'level', level: levelOfVolts(value!, 5) as 0 | 1 } : { kind: 'voltage', volts: expect.closeTo(value!, 6) }
    );
    expect(some.map(({ volts }) => readAt(inverter, 'VIN', volts, 'OUT'))).toEqual(expected);
  });
});

describe('a gate that nothing drives', () => {
  /** Two transistors in a row on a 5 V source, their gates joined to each other and to nothing else. */
  const inARow = (top: DigiNode, bottom: DigiNode): ProjectState => {
    const [topIn, topOut] = top.type === 'pmos' ? ['s', 'd'] : ['d', 's'];
    const [bottomIn, bottomOut] = bottom.type === 'pmos' ? ['s', 'd'] : ['d', 's'];
    return {
      nodes: [battery('V', 5), part('GND', 'ground'), { ...top, id: 'M1', data: { ...top.data, label: 'M1' } }, { ...bottom, id: 'M2', data: { ...bottom.data, label: 'M2' } }],
      edges: [
        wire('V/s:neg', 'GND/t:gnd'), wire('V/s:pos', `M1/t:${topIn}`), wire(`M1/s:${topOut}`, `M2/t:${bottomIn}`),
        wire(`M2/s:${bottomOut}`, 'GND/t:gnd'), wire('M1/s:g', 'M2/t:g'),
      ],
    };
  };
  const [n, p] = [part('n', 'nmos', NMOS), part('p', 'pmos', PMOS)];
  const middle = (circuit: ProjectState): string => (circuit.nodes[2].type === 'pmos' ? 's:d' : 's:s');
  const WHY = 'nothing drives the gate of M1, so it is not known whether it conducts';

  test.each([['two NMOS', inARow(n, n)], ['two PMOS', inARow(p, p)], ['a PMOS on an NMOS', inARow(p, n)]])('gives no value between %s, on the canvas and in a sweep', (_, circuit) => {
    for (const what of [{ handle: middle(circuit) }, 'current'] as const) {
      const result = sweep(circuit, { sourceId: 'V', from: 1, to: 5, measure: { nodeId: 'M1', what } });
      if (result.kind === 'refused') throw new Error(result.reason);
      expect(result.points.every(({ value }) => value === null)).toBe(true);
      expect(result.gaps).toEqual([{ from: 1, to: 5, reason: `No value from 1.00 V to 5.00 V: ${WHY}.` }]);
    }
    for (const volts of [1, 3, 5]) expect(readAt(circuit, 'V', volts, 'M1', middle(circuit))).toEqual({ kind: 'unknown', why: 'floating' });
    const solved = simulate(circuit.nodes, circuit.edges);
    const [source, , top] = solved;
    expect(top.data.current).toBeUndefined();
    expect(top.data.simWarning).toBe(`Not simulated: ${WHY}`);
    expect(source.data.voltages).toEqual({ pos: 5, neg: 0 });
  });

  test('also behind a switch that is open, and has a value again when it is closed', () => {
    const circuit = (closed: boolean): ProjectState => ({
      nodes: [part('VDD', 'vdd', { label: 'VDD', param: 5 }), part('s', 'analogSwitch', { closed }), part('r', 'resistor', { param: 1000 }), part('n', 'nmos', NMOS), part('GND', 'ground')],
      edges: [wire('VDD/s:vdd', 's/t:a'), wire('s/s:b', 'n/t:g'), wire('VDD/s:vdd', 'r/t:a'), wire('r/s:b', 'n/t:d'), wire('n/s:s', 'GND/t:gnd')],
    });
    expect(readAt(circuit(false), '', 0, 'n', 't:d')).toEqual({ kind: 'unknown', why: 'floating' });
    expect(readAt(circuit(true), '', 0, 'n', 't:d')).toEqual({ kind: 'voltage', volts: expect.any(Number) });
  });

  test('leaves the rest of the circuit alone', () => {
    const nodes = [part('VDD', 'vdd', { label: 'VDD', param: 5 }), part('GND', 'ground'), part('r1', 'resistor', { param: 1000 }), part('r2', 'resistor', { param: 1000 }), part('n', 'nmos', NMOS)];
    const edges: DigiEdge[] = [wire('VDD/s:vdd', 'r1/t:a'), wire('r1/s:b', 'r2/t:a'), wire('r2/s:b', 'GND/t:gnd'), wire('VDD/s:vdd', 'n/t:d'), wire('n/s:s', 'GND/t:gnd')];
    const solved = simulate(nodes, edges);
    expect(solved[2].data.voltages).toEqual({ a: 5, b: expect.closeTo(2.5, 6) });
    expect(solved[2].data.current).toBeCloseTo(0.0025, 6);
    expect(solved[2].data.simWarning).toBeUndefined();
    const report = solveCircuit(nodes, edges);
    expect(report).toMatchObject({ status: 'ok', warnings: ['n: nothing drives the gate of n, so it is not known whether it conducts'] });
    expect(report.status === 'ok' && report.currents).not.toHaveProperty('n');
  });
});
