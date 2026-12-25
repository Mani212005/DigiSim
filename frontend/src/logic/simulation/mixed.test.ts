/**
 * @file mixed.test.ts
 * @description Tests gates, Inputs and clocks that drive resistors, LEDs and transistors, and what is
 * said where the level and the voltage on a wire do not fit together.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode, NodeData } from '../../types';
import { saveElements } from '../library/personalLibrary';
import { withHighVolts } from '../wiring/highVolts';
import { part, wire } from './flipFlops.fixture';
import { simulate } from './index';
import { readPin } from './readings';

const LED_OHMS = 8 + 40;
const R = 220;
/** Amps through an LED behind R on a source of so many volts. */
const amps = (volts: number): number => (volts - 1.9) / (R + LED_OHMS);

/** R, an LED and ground, on whatever drives `from`. */
const lamp = (from: string): { nodes: DigiNode[]; edges: DigiEdge[] } => ({
  nodes: [part('r', 'resistor', { param: R }), part('led', 'led'), part('gnd', 'ground')],
  edges: [wire(from, 'r/t:a'), wire('r/s:b', 'led/t:anode'), wire('led/s:cathode', 'gnd/t:gnd')],
});

const solve = (nodes: DigiNode[], edges: DigiEdge[], time?: Parameters<typeof simulate>[2]): Record<string, NodeData> =>
  Object.fromEntries(simulate(nodes, edges, time).map(({ id, data }) => [id, data]));

const inverter: CustomComponentDefinition = {
  id: 'inverter', name: 'Inverter', category: '', createdAt: '', updatedAt: '',
  pins: [{ id: 'in', label: 'IN', type: 'INPUT', side: 'LEFT' }, { id: 'out', label: 'OUT', type: 'OUTPUT', side: 'RIGHT' }],
  subcircuit: { nodes: [part('in', 'input'), part('n', 'notGate'), part('out', 'output')], edges: [wire('in', 'n/a'), wire('n', 'out')] },
};

beforeEach(() => localStorage.clear());

test('an Input lights an LED through a resistor, with 5 V', () => {
  const { nodes, edges } = lamp('A');
  const on = solve([part('A', 'input', { value: 1 }), ...nodes], edges);
  expect(on.led.current).toBeCloseTo(amps(5), 5);
  expect(on.led.brightness).toBeGreaterThan(0.8);
  expect(on.A).toMatchObject({ value: 1, current: expect.any(Number), voltageDrop: expect.any(Number) });
  expect(on.A.current).toBeCloseTo(amps(5), 5);
  expect(on.A.voltageDrop).toBeCloseTo(5 - 40 * amps(5), 5);
  expect(Object.values(on).some(({ notSimulated, simWarning }) => notSimulated || simWarning)).toBe(false);
  const off = solve([part('A', 'input', { value: 0 }), ...nodes], edges);
  expect(off.led).toMatchObject({ current: 0, brightness: 0 });
});

test('the supply on the canvas sets the voltage, and otherwise the user', () => {
  const { nodes, edges } = lamp('A');
  const parts = [part('A', 'input', { value: 1 }), ...nodes];
  expect(solve([...parts, part('v', 'vdd', { label: 'VDD', param: 3.3 })], edges).led.current).toBeCloseTo(amps(3.3), 5);
  const chosen = withHighVolts(parts, 9);
  expect(solve(chosen, edges).led.current).toBeCloseTo(amps(9), 5);
  expect(solve([...chosen, part('v', 'vdd', { label: 'VDD', param: 3.3 })], edges).led.current).toBeCloseTo(amps(3.3), 5);
});

test('a gate, a clock and an element do the same', () => {
  saveElements([inverter]);
  const gate = lamp('g');
  expect(solve([part('A', 'input'), part('g', 'notGate'), ...gate.nodes], [wire('A', 'g/a'), ...gate.edges]).led.current).toBeCloseTo(amps(5), 5);
  const clock = lamp('c/s:out');
  const ticking = [part('c', 'clockSource', { param: 1 }), ...clock.nodes];
  expect(solve(ticking, clock.edges, { seconds: 0, micros: 0 }).led.current).toBeCloseTo(amps(5), 5);
  expect(solve(ticking, clock.edges, { seconds: 0.5, micros: 0.5 }).led.current).toBe(0);
  const element = lamp('e/s:out');
  const placed = [part('A', 'input'), part('e', 'customComponent', { subcircuitRef: 'inverter', value: {} }), ...element.nodes];
  expect(solve(placed, [wire('A', 'e/t:in'), ...element.edges]).led.current).toBeCloseTo(amps(5), 5);
});

test('two Inputs drive the two ends of an LED', () => {
  const nodes = [part('A', 'input', { value: 1 }), part('B', 'input'), part('r', 'resistor', { param: R }), part('led', 'led')];
  const edges = [wire('A', 'r/t:a'), wire('r/s:b', 'led/t:anode'), wire('B', 'led/t:cathode')];
  expect(solve(nodes, edges).led.current).toBeCloseTo((5 - 1.9) / (R + LED_OHMS + 40), 5);
});

test('an Output on the wire of a gate keeps its level', () => {
  const { nodes, edges } = lamp('A');
  const solved = simulate([part('A', 'input', { value: 1 }), part('Y', 'output'), ...nodes], [wire('A', 'Y'), ...edges]);
  expect(readPin(solved[1])).toEqual({ kind: 'level', level: 1 });
});

test('an Output behind a resistor shows its voltage', () => {
  const nodes = [part('A', 'input', { value: 1 }), part('r', 'resistor', { param: 960 }), part('s', 'resistor', { param: 1000 }), part('gnd', 'ground'), part('Y', 'output')];
  const edges = [wire('A', 'r/t:a'), wire('r/s:b', 's/t:a'), wire('s/s:b', 'gnd/t:gnd'), wire('r/s:b', 'Y')];
  expect(readPin(simulate(nodes, edges)[4])).toEqual({ kind: 'voltage', volts: expect.closeTo(2.5, 5) });
});

test('a transistor switches an LED for an Input', () => {
  const fet = { techNode: '180nm', width: 100, length: 0.18 };
  const nodes = [
    part('A', 'input', { value: 1 }), part('m', 'nmos', fet), part('gnd', 'ground'), part('v', 'vdd', { label: 'VDD', param: 5 }),
    part('r', 'resistor', { param: R }), part('led', 'led'),
  ];
  const edges = [wire('A', 'm/t:g'), wire('m/s:s', 'gnd/t:gnd'), wire('v/s:vdd', 'r/t:a'), wire('r/s:b', 'led/t:anode'), wire('led/s:cathode', 'm/t:d')];
  expect(solve(nodes, edges).led.current).toBeGreaterThan(0.005);
  expect(solve([part('A', 'input'), ...nodes.slice(1)], edges).led.current).toBeLessThan(1e-6);
});

describe('says so', () => {
  test('when an LED without a resistor pulls the wire of a gate down', () => {
    const nodes = [part('A', 'input', { value: 1 }), part('led', 'led'), part('gnd', 'ground'), part('g', 'notGate'), part('Y', 'output')];
    const solved = solve(nodes, [wire('A', 'led/t:anode'), wire('led/s:cathode', 'gnd/t:gnd'), wire('A', 'g/a'), wire('g', 'Y')]);
    expect(solved.led.simWarning).toMatch(/overcurrent/);
    expect(solved.g.simWarning).toBe('Input A is at 2.42 V, which is not a clear 1. It was simulated as a 1');
    expect(solved.g.notSimulated).toBeUndefined();
    expect(solved.Y.value).toBe(0);
  });

  test('when an analog part drives a gate, on the gate and on what follows', () => {
    const nodes = [part('A', 'input', { value: 1 }), part('r', 'resistor', { param: 100 }), part('g', 'notGate'), part('Y', 'output')];
    const solved = solve(nodes, [wire('A', 'r/t:a'), wire('r/s:b', 'g/a'), wire('g', 'Y')]);
    expect(solved.g).toMatchObject({ notSimulated: true, simWarning: expect.stringMatching(/gates cannot read a voltage yet/) });
    expect(solved.Y.notSimulated).toBe(true);
    expect(solved.r.notSimulated).toBeUndefined();
  });

  test('when a gate without a clear level should light an LED', () => {
    const { nodes, edges } = lamp('g');
    const solved = solve([part('g', 'notGate', { value: 'X' }), part('A', 'input'), part('B', 'input', { value: 1 }), ...nodes], [wire('A', 'g/a'), wire('B', 'g/a'), ...edges]);
    expect(solved.led).toMatchObject({ notSimulated: true, simWarning: 'Not simulated: g gives no clear 0 or 1' });
  });

  test('and stops saying so when the cause is gone', () => {
    const nodes = [part('A', 'input', { value: 1 }), part('r', 'resistor', { param: 100 }), part('g', 'notGate')];
    const flagged = simulate(nodes, [wire('A', 'r/t:a'), wire('r/s:b', 'g/a')]);
    const [, , gate] = simulate(flagged, [wire('A', 'g/a')]);
    expect(gate.data).toMatchObject({ value: 0 });
    expect(gate.data.simWarning).toBeUndefined();
    expect(gate.data.notSimulated).toBeUndefined();
  });
});
