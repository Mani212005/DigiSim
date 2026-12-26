/**
 * @file sweep.test.ts
 * @description Holds swept curves to values worked out by hand from the 180 nm model card, with the
 * square law: K' = mobility × oxide capacitance, 0.5·K'·W/L·(Vgs − Vth)²·(1 + λ·Vds) in saturation and
 * K'·W/L·((Vgs − Vth)·Vds − Vds²/2)·(1 + λ·Vds) below it. An inverter's Vout is where both currents agree.
 */

import type { DigiEdge, DigiNode, ProjectState } from '../../types';
import { saveElements } from '../library/personalLibrary';
import { part, wire } from './flipFlops.fixture';
import { sweep, sweepRange } from './sweep';
import type { SweepPoint, SweepRequest } from './sweep';

const NMOS = { techNode: '180nm', width: 1.2, length: 0.18 };
const PMOS = { techNode: '180nm', width: 2.4, length: 0.18 };
const battery = (id: string, volts: number): DigiNode => part(id, 'vsource', { param: volts });

/** An inverter on a source of so many volts; Vin is a source, or an Input. */
const inverter = (volts: number, vin: DigiNode = battery('vin', 0)): ProjectState => {
  const [vinPin, toGround] = vin.type === 'input' ? ['vin', []] : ['vin/s:pos', [wire('vin/s:neg', 'gnd/t:gnd')]];
  return {
    nodes: [battery('supply', volts), vin, part('p', 'pmos', PMOS), part('n', 'nmos', NMOS), part('gnd', 'ground'), part('Y', 'output')],
    edges: [
      wire('supply/s:pos', 'p/t:s'), wire('supply/s:neg', 'gnd/t:gnd'), wire('p/s:d', 'n/t:d'), wire('n/s:s', 'gnd/t:gnd'),
      wire('p/s:d', 'Y'), wire(vinPin, 'p/t:g'), wire(vinPin, 'n/t:g'), ...(toGround as DigiEdge[]),
    ],
  };
};
const VOUT: SweepRequest = { sourceId: 'vin', measure: { nodeId: 'Y', what: { handle: null } } };

const curveOf = (circuit: ProjectState, request: SweepRequest): Extract<ReturnType<typeof sweep>, { kind: 'curve' }> => {
  const result = sweep(circuit, request);
  if (result.kind === 'refused') throw new Error(result.reason);
  return result;
};
/** The value of a curve at a voltage that is one of its steps. */
const valueAt = (circuit: ProjectState, request: SweepRequest, volts: number): number | null =>
  curveOf(circuit, request).points.find((point) => Math.abs(point.volts - volts) < 1e-9)!.value;

beforeEach(() => localStorage.clear());

describe('against values worked out by hand', () => {
  test.each([[1, 4.8997], [1.5, 4.5631], [2, 3.696], [2.2, 2.3236], [2.5, 0.8213], [3, 0.3386], [4, 0.0296]])(
    'an inverter on 5 V gives Vout for Vin = %s V',
    (vin, vout) => expect(valueAt(inverter(5), VOUT, vin)).toBeCloseTo(vout, 3)
  );

  // The automatic bulk of the PMOS is at the supply, also when that is below the 1.8 V of the technology.
  test.each([[0.5, 1.1899], [0.55, 1.1423], [0.6, 0.0515], [0.7, 0.0029]])('an inverter on 1.2 V gives Vout for Vin = %s V', (vin, vout) =>
    expect(valueAt(inverter(1.2), { ...VOUT, from: 0, to: 1 }, vin)).toBeCloseTo(vout, 3)
  );

  test.each([[1, 4.7769e-4], [2, 3.79389e-3], [3, 1.026838e-2], [5, 3.269221e-2]])('an NMOS on 5 V carries its current at Vgs = %s V', (vgs, amps) => {
    const nodes = [battery('vdd', 5), battery('vg', 0), part('n', 'nmos', NMOS), part('gnd', 'ground')];
    const edges = [
      wire('vdd/s:pos', 'n/t:d'), wire('vdd/s:neg', 'gnd/t:gnd'), wire('vg/s:pos', 'n/t:g'), wire('vg/s:neg', 'gnd/t:gnd'), wire('n/s:s', 'gnd/t:gnd'),
    ];
    const request: SweepRequest = { sourceId: 'vg', measure: { nodeId: 'n', what: 'current' } };
    expect(valueAt({ nodes, edges }, request, vgs)! / amps).toBeCloseTo(1, 4);
    expect(valueAt({ nodes, edges }, request, 0.4)).toBe(0);
  });

  test.each([[0, 1.813328e-2], [2, 5.695528e-3], [3, 2.104345e-3], [4, 2.649592e-4]])('a PMOS on 5 V carries its current at Vg = %s V', (vg, amps) => {
    const nodes = [battery('vdd', 5), battery('vg', 0), part('p', 'pmos', PMOS), part('gnd', 'ground')];
    const edges = [
      wire('vdd/s:pos', 'p/t:s'), wire('vdd/s:neg', 'gnd/t:gnd'), wire('vg/s:pos', 'p/t:g'), wire('vg/s:neg', 'gnd/t:gnd'), wire('p/s:d', 'gnd/t:gnd'),
    ];
    const request: SweepRequest = { sourceId: 'vg', measure: { nodeId: 'p', what: 'current' } };
    expect(valueAt({ nodes, edges }, request, vg)! / amps).toBeCloseTo(1, 4);
    expect(valueAt({ nodes, edges }, request, 4.6)).toBe(0);
  });
});

describe('Input and Output', () => {
  test('an Input is turned like a source, although the circuit runs in levels', () => {
    const digital = inverter(5, part('vin', 'input'));
    const { points } = curveOf(digital, VOUT);
    expect(points).toEqual(curveOf(inverter(5), VOUT).points.map(({ volts, value }) => ({ volts, value: expect.closeTo(value!, 6) })));
  });

  test('an Input that is not turned holds its level, at the voltage of the supply', () => {
    const nand: ProjectState = {
      nodes: [
        part('v', 'vdd', { label: 'VDD', param: 5 }), part('A', 'input'), part('B', 'input', { value: 1 }), part('gnd', 'ground'), part('Y', 'output'),
        part('pa', 'pmos', PMOS), part('pb', 'pmos', PMOS), part('na', 'nmos', NMOS), part('nb', 'nmos', NMOS),
      ],
      edges: [
        wire('v/s:vdd', 'pa/t:s'), wire('v/s:vdd', 'pb/t:s'), wire('pa/s:d', 'na/t:d'), wire('pb/s:d', 'na/t:d'), wire('na/s:s', 'nb/t:d'),
        wire('nb/s:s', 'gnd/t:gnd'), wire('A', 'pa/t:g'), wire('A', 'na/t:g'), wire('B', 'pb/t:g'), wire('B', 'nb/t:g'), wire('na/s:d', 'Y'),
      ],
    };
    const ends = (circuit: ProjectState): (number | null)[] => {
      const { points } = curveOf(circuit, { ...VOUT, sourceId: 'A' });
      return [points[0].value, points[points.length - 1].value];
    };
    expect(ends(nand)).toEqual([expect.closeTo(5, 3), expect.closeTo(0, 3)]);
    const withB0 = { ...nand, nodes: nand.nodes.map((node) => (node.id === 'B' ? { ...node, data: { ...node.data, value: 0 } } : node)) };
    expect(ends(withB0)).toEqual([expect.closeTo(5, 3), expect.closeTo(5, 3)]);
  });

  test('works through an element, and leaves the circuit as it was', () => {
    const { nodes, edges } = inverter(5, part('vin', 'input'));
    saveElements([
      {
        id: 'inv', name: 'Inverter', category: '', createdAt: '', updatedAt: '', subcircuit: { nodes, edges },
        pins: [{ id: 'vin', label: 'IN', type: 'INPUT', side: 'LEFT' }, { id: 'Y', label: 'OUT', type: 'OUTPUT', side: 'RIGHT' }],
      },
    ]);
    const placed = { nodes: [part('A', 'input'), part('e', 'customComponent', { subcircuitRef: 'inv', value: {} }), part('Z', 'output')], edges: [wire('A', 'e/t:vin'), wire('e/s:Y', 'Z')] };
    const before = JSON.stringify(placed);
    for (const measure of [{ nodeId: 'Z', what: { handle: null } }, { nodeId: 'e', what: { handle: 's:Y' } }]) {
      expect(valueAt(placed, { sourceId: 'A', measure }, 2)).toBeCloseTo(3.696, 3);
    }
    expect(JSON.stringify(placed)).toBe(before);
  });
});

test('starts at 0 and ends at the supply, unless told otherwise', () => {
  expect(sweepRange(inverter(3.3).nodes, 'vin')).toEqual({ from: 0, to: 3.3 });
  const { points } = curveOf(inverter(5), { ...VOUT, from: 1, to: 2 });
  expect([points[0].volts, points[points.length - 1].volts]).toEqual([1, 2]);
});

test('leaves a gap where both transistors are off, and says why', () => {
  const { points, gaps } = curveOf(inverter(0.7), VOUT);
  expect(gaps).toHaveLength(1);
  expect(gaps[0].reason).toBe('No value from 0.25 V to 0.45 V: nothing holds the wire there, because every transistor or switch on it is off.');
  expect(points.filter(({ value }) => value === null).every(({ volts }) => volts > 0.24 && volts < 0.46)).toBe(true);
});

test('says why it cannot sweep', () => {
  const withGate = inverter(5, part('vin', 'input'));
  const gated = { nodes: [...withGate.nodes, part('g', 'notGate')], edges: [...withGate.edges, wire('p/s:d', 'g/a')] };
  const reasons = [
    sweep(gated, VOUT),
    sweep(inverter(5), { ...VOUT, sourceId: 'n' }),
    sweep({ ...inverter(5), nodes: [...inverter(5).nodes, part('far', 'resistor', { param: 1 })] }, { ...VOUT, measure: { nodeId: 'far', what: { handle: 's:a' } } }),
    sweep({ nodes: [...inverter(5).nodes, part('c', 'capacitor')], edges: [...inverter(5).edges, wire('p/s:d', 'c/t:a')] }, VOUT),
  ].map((result) => (result.kind === 'refused' ? result.reason : 'swept'));
  expect(reasons).toEqual([
    'g is in this circuit, and only transistors, resistors, LEDs, switches and sources can be swept.',
    'Choose a voltage source or an Input to turn.',
    'What is measured is not connected to what is turned.',
    'c is in this circuit, and only transistors, resistors, LEDs, switches and sources can be swept.',
  ]);
});

test('follows a signal through a long chain of inverters', () => {
  const count = 20;
  const stages = Array.from({ length: count }, (_, nth) => nth);
  const from = (nth: number): string => (nth === 0 ? 'A' : `p${nth - 1}/s:d`);
  const chain: ProjectState = {
    nodes: [
      part('v', 'vdd', { label: 'VDD', param: 5 }), part('gnd', 'ground'), part('A', 'input'), part('Y', 'output'),
      ...stages.flatMap((nth) => [part(`p${nth}`, 'pmos', PMOS), part(`n${nth}`, 'nmos', NMOS)]),
    ],
    edges: [
      ...stages.flatMap((nth) => [
        wire('v/s:vdd', `p${nth}/t:s`), wire(`p${nth}/s:d`, `n${nth}/t:d`), wire(`n${nth}/s:s`, 'gnd/t:gnd'),
        wire(from(nth), `p${nth}/t:g`), wire(from(nth), `n${nth}/t:g`),
      ]),
      wire(from(count), 'Y'),
    ],
  };
  const { points, gaps } = curveOf(chain, { ...VOUT, sourceId: 'A' });
  expect(gaps).toEqual([]);
  expect(points[0].value).toBeCloseTo(0, 6);
  expect(points[points.length - 1].value).toBeCloseTo(5, 6);
});

test('goes on from the state that the circuit is in, so a latch switches later than halfway in both directions', () => {
  const inverterOn = (nth: number, input: string): DigiEdge[] => [
    wire('vdd/s:vdd', `p${nth}/t:s`), wire(`p${nth}/s:d`, `n${nth}/t:d`), wire(`n${nth}/s:s`, 'gnd/t:gnd'), wire(input, `p${nth}/t:g`), wire(input, `n${nth}/t:g`),
  ];
  const latch: ProjectState = {
    nodes: [
      part('vdd', 'vdd', { param: 5 }), part('gnd', 'ground'), battery('vin', 0), part('r', 'resistor', { param: 100 }),
      part('p1', 'pmos', PMOS), part('n1', 'nmos', NMOS), part('p2', 'pmos', PMOS), part('n2', 'nmos', NMOS),
    ],
    edges: [wire('vin/s:neg', 'gnd/t:gnd'), wire('vin/s:pos', 'r/t:a'), ...inverterOn(1, 'r/s:b'), ...inverterOn(2, 'p1/s:d'), wire('p2/s:d', 'r/t:b')],
  };
  /** Input voltage at which the output passes the middle. */
  const switchesAt = (from: number, to: number): number => {
    const { points } = curveOf(latch, { sourceId: 'vin', from, to, measure: { nodeId: 'p1', what: { handle: 's:d' } } });
    const isHigh = ({ value }: SweepPoint): boolean => value! > 2.5;
    return points.find((point) => isHigh(point) !== isHigh(points[0]))!.volts;
  };
  expect(switchesAt(0, 5)).toBeGreaterThan(switchesAt(5, 0) + 0.5);
});
