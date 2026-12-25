/**
 * @file solveReport.test.ts
 * @description Checks the plain-data solver report against circuits with answers worked out by hand.
 */

import { solveCircuit } from './solveReport';
import type { DigiEdge, DigiNode, NodeData, SolveReport } from '../../types';

const part = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({
  id, type, position: { x: 0, y: 0 }, data: { label: id, ...data },
});

/** Solve a circuit that must have an answer. */
const solved = (nodes: DigiNode[], edges: DigiEdge[]): Extract<SolveReport, { status: 'ok' }> => {
  const report = solveCircuit(nodes, edges);
  if (report.status !== 'ok') throw new Error(JSON.stringify(report));
  return report;
};

/** Wire two "part/terminal" ends; a part without a slash has one terminal. */
const wire = (from: string, to: string): DigiEdge => {
  const [source, out] = from.split('/');
  const [target, into] = to.split('/');
  return { id: `${from}-${to}`, source, target, sourceHandle: out ? `s:${out}` : null, targetHandle: into ? `t:${into}` : null };
};

/** CMOS NAND: two PMOS in parallel above two NMOS in series. */
const nand = (a: number, b: number): [DigiNode[], DigiEdge[]] => [
  [part('A', 'input', { value: a }), part('B', 'input', { value: b }), part('VDD', 'vsource', { param: 1.8 }), part('G', 'ground'),
    part('P1', 'pmos'), part('P2', 'pmos'), part('N1', 'nmos'), part('N2', 'nmos'), part('Y', 'output')],
  [wire('A', 'P1/g'), wire('A', 'N1/g'), wire('B', 'P2/g'), wire('B', 'N2/g'), wire('VDD/pos', 'P1/s'), wire('VDD/pos', 'P2/s'), wire('VDD/neg', 'G/gnd'),
    wire('P1/d', 'Y'), wire('P2/d', 'Y'), wire('N1/d', 'Y'), wire('N1/s', 'N2/d'), wire('N2/s', 'G/gnd')],
];

test('solves a series LED: (5 - 1.9) / (220 + 8) = 13.6 mA', () => {
  const report = solved(
    [part('V', 'vsource', { param: 5 }), part('R', 'resistor', { param: 220 }), part('D', 'led'), part('G', 'ground')],
    [wire('V/pos', 'R/a'), wire('R/b', 'D/anode'), wire('D/cathode', 'G/gnd'), wire('V/neg', 'G/gnd')],
  );
  expect(report.currents!.D).toBeCloseTo(3.1 / 228, 7);
  expect(report.terminal_voltages!.D.anode).toBeCloseTo(1.9 + 8 * (3.1 / 228), 5);
  expect(report.logic_values).toBeUndefined();
});

test.each([[0, 0, 1], [0, 1, 1], [1, 0, 1], [1, 1, 0]])('CMOS NAND %i,%i gives %i', (a, b, y) => {
  expect(solveCircuit(...nand(a, b))).toEqual({ status: 'ok', logic_values: { A: a, B: b, Y: y } });
});

test('reports a floating CMOS output as Z', () => {
  const report = solved([part('A', 'input', { value: 0 }), part('N', 'nmos'), part('G', 'ground'), part('Y', 'output')],
    [wire('A', 'N/g'), wire('N/s', 'G/gnd'), wire('N/d', 'Y')]);
  expect(report.logic_values!.Y).toBe('Z');
});

test('settles a gate chain drawn in reverse order', () => {
  const count = 120;
  const gates = Array.from({ length: count }, (_, i) => part(`N${i}`, 'notGate')).reverse();
  const edges = Array.from({ length: count - 1 }, (_, i) => wire(`N${i}`, `N${i + 1}`));
  const report = solved([part('Y', 'output'), ...gates, part('I', 'input', { value: 1 })], [...edges, wire('I', 'N0'), wire(`N${count - 1}`, 'Y')]);
  expect(report.logic_values!.Y).toBe(1);
});

test('settles a long pass-transistor chain', () => {
  const count = 80;
  const fets = Array.from({ length: count }, (_, i) => part(`M${i}`, 'nmos')).reverse();
  const edges = Array.from({ length: count }, (_, i) => [wire('EN', `M${i}/g`), i ? wire(`M${i - 1}/d`, `M${i}/s`) : wire('G/gnd', 'M0/s')]).flat();
  const report = solved([part('EN', 'input', { value: 1 }), part('G', 'ground'), part('Y', 'output'), ...fets], [...edges, wire(`M${count - 1}/d`, 'Y')]);
  expect(report.logic_values!.Y).toBe(0);
});

const loop = [part('N1', 'notGate'), part('N2', 'notGate'), part('N3', 'notGate')];
test.each<[string, DigiNode[], DigiEdge[], RegExp]>([
  ['a part without a model', [part('V', 'vsource', { param: 5 }), part('C', 'capacitor', { param: 1 })], [wire('V/pos', 'C/a')], /C.*capacitor/],
  ['a feedback loop', loop, [wire('N1', 'N2'), wire('N2', 'N3'), wire('N3', 'N1')], /feedback/],
  ['a gate with an open input', [part('I', 'input', { value: 1 }), part('A', 'andGate')], [wire('I', 'A/a')], /input b/],
  ['gates with transistors', [part('I', 'input', { value: 1 }), part('N', 'notGate'), part('M', 'nmos')], [wire('I', 'N'), wire('N', 'M/g')], /logic/],
  ['two wires on one gate input', [part('I', 'input', { value: 1 }), part('J', 'input', { value: 0 }), part('N', 'notGate')], [wire('I', 'N'), wire('J', 'N')], /input a/],
])('does not support %s', (_, nodes, edges, reason) => {
  const report = solveCircuit(nodes, edges);
  expect(report).toEqual({ status: 'not_supported', reason: expect.stringMatching(reason) });
});

test.each<[string, DigiNode[], DigiEdge[]]>([
  ['an empty circuit', [], []],
  ['a resistor without a value', [part('R', 'resistor')], []],
  ['a negative resistor', [part('R', 'resistor', { param: -5 })], []],
  ['an input without a level', [part('I', 'input')], []],
  ['a wire without a terminal', [part('V', 'vsource', { param: 5 }), part('R', 'resistor', { param: 5 })], [wire('V', 'R')]],
  ['an unknown terminal', [part('V', 'vsource', { param: 5 }), part('R', 'resistor', { param: 5 })], [wire('V/pos', 'R/left')]],
  ['a wire to nowhere', [part('R', 'resistor', { param: 5 })], [wire('R/a', 'Q/a')]],
  ['two parts with one id', [part('R', 'resistor', { param: 5 }), part('R', 'resistor', { param: 5 })], []],
])('rejects %s', (_, nodes, edges) => {
  expect(solveCircuit(nodes, edges)).toEqual({ status: 'error', error: expect.any(String) });
});
