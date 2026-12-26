/**
 * @file signalHistory.test.ts
 * @description Tests what the user can pick to record: the wire on a pin, and the current through a part.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { part, wire } from './flipFlops.fixture';
import { simulate } from './index';
import { createSignalHistory, MAX_WATCHED } from './signalHistory';
import type { Measurement, SignalHistory, Watched } from './signalHistory';

const FET = { techNode: '180nm', width: 1.2, length: 0.18 };
const CMOS = [wire('p/s:d', 'n/t:d'), wire('n/s:s', 'gnd/t:gnd')];
/** An inverter on a 5 V source, with a second source on its input. */
const analog = (vin: number): DigiNode[] => [
  part('supply', 'vsource', { param: 5 }), part('vin', 'vsource', { param: vin }), part('p', 'pmos', FET), part('n', 'nmos', FET), part('gnd', 'ground'),
];
const ANALOG_WIRES = [
  ...CMOS, wire('supply/s:pos', 'p/t:s'), wire('supply/s:neg', 'gnd/t:gnd'), wire('vin/s:neg', 'gnd/t:gnd'),
  wire('vin/s:pos', 'p/t:g'), wire('vin/s:pos', 'n/t:g'),
];
/** The same with an Input instead, which is solved in levels. */
const digital = (value: 0 | 1): DigiNode[] => [
  part('A', 'input', { value }), part('supply', 'vsource', { param: 5 }), part('p', 'pmos', FET), part('n', 'nmos', FET), part('gnd', 'ground'),
];
const DIGITAL_WIRES = [...CMOS, wire('supply/s:pos', 'p/t:s'), wire('supply/s:neg', 'gnd/t:gnd'), wire('A', 'p/t:g'), wire('A', 'n/t:g')];

const VOUT: Watched = { id: 'pick:vout', label: 'Vout', nodeId: 'p', what: { handle: 's:d' } };
const SUPPLY: Watched = { id: 'pick:supply', label: 'Supply', nodeId: 'supply', what: 'current' };

let now = 0;
let history: SignalHistory;
beforeEach(() => {
  localStorage.clear();
  now = 0;
  history = createSignalHistory(undefined, () => now);
});
const run = (nodes: DigiNode[], edges: DigiEdge[], seconds = 1): void => {
  now += seconds * 1000;
  history.record(simulate(nodes, edges), edges);
};
const samplesOf = (id: string): [number, Measurement][] =>
  history.signals().find((signal) => signal.id === id)!.samples.map(({ time, reading }) => [time, reading]);

test('records the voltage of a wire and the current of a source, only once they were picked', () => {
  run(analog(0), ANALOG_WIRES);
  expect(history.signals()).toEqual([]);
  history.watch([VOUT, SUPPLY]);
  for (const vin of [0, 0, 1.5, 5]) run(analog(vin), ANALOG_WIRES);
  const out = samplesOf('pick:vout');
  expect(out.map(([time]) => time)).toEqual([1, 4, 5]);
  const volts = out.map(([, reading]) => (reading.kind === 'voltage' ? reading.volts : NaN));
  expect(volts[0]).toBeCloseTo(5, 2);
  expect(volts[2]).toBeCloseTo(0, 2);
  const currents = samplesOf('pick:supply').map(([, reading]) => (reading.kind === 'current' ? reading.amps : NaN));
  expect(currents[0]).toBeLessThan(1e-6);
  expect(currents[1]).toBeGreaterThan(1e-5);
});

test('reads a wire between transistors in a circuit of levels, where the source has no current', () => {
  history.watch([VOUT, SUPPLY]);
  run(digital(0), DIGITAL_WIRES);
  run(digital(1), DIGITAL_WIRES);
  expect(samplesOf('pick:vout')).toEqual([[1, { kind: 'level', level: 1 }], [2, { kind: 'level', level: 0 }]]);
  expect(samplesOf('pick:supply')).toEqual([[1, { kind: 'unknown', why: 'notSimulated' }]]);
});

test('reads a wire through its dot, and follows it when it is wired to something else', () => {
  const nodes = [part('A', 'input', { value: 1 }), part('dot', 'junction'), part('g', 'notGate'), part('B', 'input')];
  const edges = [wire('A', 'dot/t:dot'), wire('dot/s:dot', 'g/a')];
  history.watch([{ id: 'pick:dot', label: 'Dot', nodeId: 'dot', what: { handle: null } }]);
  run(nodes, edges);
  run(nodes, [wire('B', 'dot/t:dot'), wire('dot/s:dot', 'g/a')]);
  expect(samplesOf('pick:dot')).toEqual([[1, { kind: 'level', level: 1 }], [2, { kind: 'level', level: 0 }]]);
});

test('records clocks without being asked', () => {
  const nodes = [part('c', 'clockSource', { param: 1 }), part('Y', 'output')];
  const edges = [wire('c/s:clk', 'Y')];
  for (const micros of [0, 0.5, 1]) {
    now += 1000;
    history.record(simulate(nodes, edges, { seconds: 0, micros }), edges);
  }
  expect(history.signals().map(({ id, type }) => [id, type])).toEqual([['c', 'clock'], ['Y', 'output']]);
  expect(samplesOf('c').map(([, reading]) => reading)).toEqual([1, 0, 1].map((level) => ({ kind: 'level', level })));
});

test('reads a new pick at once while paused, and leaves the others alone', () => {
  history.watch([VOUT]);
  run(analog(0), ANALOG_WIRES);
  history.setRunning(false);
  now += 5000;
  history.watch([VOUT, SUPPLY]);
  expect(samplesOf('pick:vout')).toHaveLength(1);
  expect(samplesOf('pick:supply').map(([time]) => time)).toEqual([1]);
});

test('starts again at 0 with a reading of everything, also while paused, and keeps the picks', () => {
  history.watch([VOUT]);
  run(digital(0), DIGITAL_WIRES);
  history.setRunning(false);
  run(digital(1), DIGITAL_WIRES);
  history.restart();
  expect(history.elapsed()).toBe(0);
  expect(history.watched()).toEqual([VOUT]);
  expect(samplesOf('A')).toEqual([[0, { kind: 'level', level: 1 }]]);
  expect(samplesOf('pick:vout')).toEqual([[0, { kind: 'level', level: 0 }]]);
  history.setRunning(true);
  run(digital(0), DIGITAL_WIRES);
  expect(samplesOf('A').map(([time]) => time)).toEqual([0, 1]);
});

test('starts a pick again when it stands for something else', () => {
  history.watch([{ ...VOUT, label: 'Before' }]);
  run(analog(0), ANALOG_WIRES);
  history.watch([VOUT]);
  expect(history.signals()).toMatchObject([{ label: 'Vout', samples: [{ time: 1 }] }]);
  now += 1000;
  history.watch([{ ...SUPPLY, id: VOUT.id }]);
  expect(history.signals()).toMatchObject([{ type: 'current', samples: [{ time: 2 }] }]);
});

test('drops a pick whose part is gone, and all of them for another circuit', () => {
  history.watch([VOUT, SUPPLY]);
  run(analog(0), ANALOG_WIRES);
  run(analog(0).filter(({ id }) => id !== 'supply'), ANALOG_WIRES);
  expect(history.watched()).toEqual([VOUT]);
  expect(history.signals()).toHaveLength(1);
  history.clear();
  expect([history.watched(), history.signals()]).toEqual([[], []]);
});

test('keeps a limited number of picks, and does nothing while a part is dragged', () => {
  history.watch(Array.from({ length: MAX_WATCHED + 5 }, (_, nth) => ({ ...VOUT, id: `pick:${nth}` })));
  expect(history.watched()).toHaveLength(MAX_WATCHED);
  const nodes = simulate(analog(0), ANALOG_WIRES);
  history.record(nodes, ANALOG_WIRES);
  const onChange = jest.fn();
  history.subscribe(onChange);
  const signals = history.signals();
  history.record(nodes.map((node) => ({ ...node, position: { x: 9, y: 9 } })), ANALOG_WIRES);
  expect(history.signals()).toBe(signals);
  expect(onChange).not.toHaveBeenCalled();
});
