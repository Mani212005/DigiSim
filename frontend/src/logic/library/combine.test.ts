/**
 * @file combine.test.ts
 * @description Tests for turning parts into an element: which pins it gets, that the circuit goes on
 * working, and that every solver and netlist sees what is inside.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode, NodeData, ProjectState } from '../../types';
import { detectCircuitIssues } from '../../components/hud/CircuitHealthBar';
import { newId } from '../circuitIds';
import { exportNetlist } from '../netlistIO';
import { simulate } from '../simulation';
import { levelAt } from '../simulation/digital';
import { generateSpiceNetlist } from '../simulation/netlistSpice';
import { makeElement, proposePins, replaceByElement } from './combine';
import type { ElementDesign } from './combine';
import { dropLostWires, elementsIn, withContents } from './elements';
import { adoptElements, saveElements } from './personalLibrary';

const part = (id: string, type: string, data: Partial<NodeData> = {}, x = 0, y = 0): DigiNode => ({
  id,
  type,
  position: { x, y },
  data: { label: id, ...data },
});
const wire = (from: string, to: string): DigiEdge => {
  const [source, sourceHandle] = from.split('/');
  const [target, targetHandle] = to.split('/');
  return {
    id: `${from}>${to}`,
    source,
    sourceHandle: sourceHandle ? `s:${sourceHandle}` : null,
    target,
    targetHandle: targetHandle ? `t:${targetHandle}` : null,
  };
};

const FET = { techNode: '180nm' as const, width: 1.2, length: 0.18, nf: 1, autoBulk: true };

/** The inverter as a user draws it, with a dot where each wire splits. */
const inverter = (vin: 0 | 1 = 0): ProjectState => ({
  nodes: [
    part('vin', 'input', { value: vin, label: 'VIN' }, -200, 60),
    part('vdd', 'vdd', { label: 'VDD', param: 5 }, 0, -100),
    part('p', 'pmos', FET, 0, 0),
    part('n', 'nmos', FET, 0, 120),
    part('gnd', 'ground', {}, 0, 240),
    part('vout', 'output', { label: 'VOUT' }, 200, 60),
    part('d1', 'junction'),
    part('d2', 'junction'),
  ],
  edges: [
    wire('vin', 'd1/dot'),
    wire('d1/dot', 'p/g'),
    wire('d1/dot', 'n/g'),
    wire('vdd/vdd', 'p/s'),
    wire('p/d', 'd2/dot'),
    wire('d2/dot', 'n/d'),
    wire('d2/dot', 'vout'),
    wire('n/s', 'gnd/gnd'),
  ],
});

const idsOf = ({ nodes }: ProjectState): Set<string> => new Set(nodes.map(({ id }) => id));

/** Combine parts the way the canvas does. */
function combine(
  circuit: ProjectState,
  ids: ReadonlySet<string> = idsOf(circuit),
  change: (design: ElementDesign) => ElementDesign = (design) => design
): { circuit: ProjectState; element: CustomComponentDefinition; placed: DigiNode } {
  const pins = proposePins(circuit, ids)!.map(({ isOptional, ...pin }) => pin);
  const element = makeElement(circuit, ids, change({ name: 'INV', pins, shape: 'RECTANGLE' }), newId);
  saveElements([element]);
  const next = replaceByElement(circuit, ids, element, newId);
  return { circuit: next, element, placed: next.nodes.find(({ type }) => type === 'customComponent')! };
}

const setInput = ({ nodes, edges }: ProjectState, label: string, value: 0 | 1): ProjectState => ({
  nodes: nodes.map((node) => (node.type === 'input' && node.data.label === label ? { ...node, data: { ...node.data, value } } : node)),
  edges,
});
const read = ({ nodes, edges }: ProjectState, label = 'VOUT'): unknown =>
  simulate(nodes, edges).find(({ type, data }) => type === 'output' && data.label === label)!.data.value;

/** Lines of one kind of part in the SPICE netlist, without its library of ready-made cells. */
const spiceParts = ({ nodes, edges }: ProjectState, letter: string): string[] =>
  generateSpiceNetlist(nodes, edges)
    .replace(/^\.subckt[\s\S]*?^\.ends.*$/gim, '')
    .split('\n')
    .filter((line) => line.startsWith(letter));

beforeEach(() => localStorage.clear());

describe('combining the whole inverter', () => {
  test('finds the four pins, each on its usual side', () => {
    const pins = proposePins(inverter(), idsOf(inverter()))!;
    expect(pins.map(({ label, type, side }) => `${label} ${type} ${side}`).sort()).toEqual([
      'GND INPUT BOTTOM',
      'VDD INPUT TOP',
      'VIN INPUT LEFT',
      'VOUT OUTPUT RIGHT',
    ]);
    expect(pins.every(({ isOptional }) => isOptional)).toBe(true);
  });

  test('leaves the symbols on the canvas, wired to the element, and it still inverts', () => {
    const { circuit, placed } = combine(inverter());
    expect(circuit.nodes.map(({ type }) => type).sort()).toEqual(['customComponent', 'ground', 'input', 'output', 'vdd']);
    expect(circuit.edges).toHaveLength(4);
    expect(placed.selected).toBe(true);
    expect(read(setInput(circuit, 'VIN', 0))).toBe(1);
    expect(read(setInput(circuit, 'VIN', 1))).toBe(0);
    expect(detectCircuitIssues(circuit.nodes, circuit.edges)).toEqual([]);
  });

  test('settles, so the canvas is not drawn over and over', () => {
    const { circuit } = combine(inverter());
    const once = simulate(circuit.nodes, circuit.edges);
    const twice = simulate(once, circuit.edges);
    const values = (nodes: DigiNode[]): unknown[] => nodes.map(({ data }) => data.value);
    values(twice).forEach((value, nth) => expect(value).toBe(values(once)[nth]));
  });

  test('two copies in a row give the input back', () => {
    const { element } = combine(inverter());
    const pin = (label: string): string => element.pins.find((p) => p.label === label)!.id;
    const copy = (id: string): DigiNode => part(id, 'customComponent', { value: {}, subcircuitRef: element.id });
    const chain = (vin: 0 | 1): ProjectState => ({
      nodes: [part('VIN', 'input', { value: vin }), copy('a'), copy('b'), part('VOUT', 'output')],
      edges: [wire('VIN', `a/${pin('VIN')}`), wire(`a/${pin('VOUT')}`, `b/${pin('VIN')}`), wire(`b/${pin('VOUT')}`, 'VOUT')],
    });
    // Their supply and ground pins are open, so each uses the supply drawn inside.
    expect([read(chain(0)), read(chain(1))]).toEqual([0, 1]);
  });

  test('without supply on its VDD pin it cannot pull up', () => {
    const { circuit } = combine(inverter());
    const off = { ...circuit, nodes: circuit.nodes.map((n) => (n.type === 'vdd' ? { ...n, data: { ...n.data, param: 0 } } : n)) };
    expect(read(off)).not.toBe(1);
  });

  test('a pin can be renamed, moved, and left out', () => {
    const { circuit, element } = combine(inverter(), undefined, (design) => ({
      ...design,
      pins: design.pins
        .filter(({ label }) => label !== 'GND')
        .map((pin) => (pin.label === 'VIN' ? { ...pin, label: 'A', side: 'TOP' as const } : pin))
        .reverse(),
    }));
    expect(element.pins.map(({ label }) => label)).not.toContain('GND');
    expect(element.pins.find(({ label }) => label === 'A')?.side).toBe('TOP');
    expect(circuit.nodes.some(({ type }) => type === 'ground')).toBe(false);
    expect(read(setInput(circuit, 'VIN', 0))).toBe(1);
    expect(read(setInput(circuit, 'VIN', 1))).toBe(0);
  });
});

describe('combining part of a circuit', () => {
  test('cut wires become pins that carry the signal the right way', () => {
    const { circuit, element } = combine(inverter(), new Set(['p', 'n']));
    expect(element.pins.map(({ label, type }) => `${label} ${type}`).sort()).toEqual([
      'GND INPUT',
      'VDD INPUT',
      'VIN INPUT',
      'VOUT OUTPUT',
    ]);
    expect(proposePins(inverter(), new Set(['p', 'n']))!.every(({ isOptional }) => !isOptional)).toBe(true);
    expect(circuit.nodes).toHaveLength(5);
    expect(read(setInput(circuit, 'VIN', 0))).toBe(1);
    expect(read(setInput(circuit, 'VIN', 1))).toBe(0);
  });

  test('one transistor of the pair keeps its wires', () => {
    const { circuit } = combine(inverter(), new Set(['p', 'vdd']));
    expect(read(setInput(circuit, 'VIN', 0))).toBe(1);
    expect(read(setInput(circuit, 'VIN', 1))).toBe(0);
  });

  test('gates between other gates', () => {
    const chain: ProjectState = {
      nodes: [part('A', 'input', { value: 1 }), part('g1', 'notGate'), part('g2', 'notGate'), part('g3', 'notGate'), part('VOUT', 'output')],
      edges: [
        { id: '1', source: 'A', target: 'g1', targetHandle: 'a' },
        { id: '2', source: 'g1', target: 'g2', targetHandle: 'a' },
        { id: '3', source: 'g2', target: 'g3', targetHandle: 'a' },
        { id: '4', source: 'g3', target: 'VOUT' },
      ],
    };
    const { circuit, element } = combine(chain, new Set(['g1', 'g2']));
    expect(element.pins.map(({ label, type }) => `${label} ${type}`)).toEqual(['A INPUT', 'OUT OUTPUT']);
    expect([read(setInput(circuit, 'A', 1)), read(setInput(circuit, 'A', 0))]).toEqual([0, 1]);
  });

  test('symbols alone cannot be combined', () => {
    expect(proposePins(inverter(), new Set(['vin', 'vout', 'd1']))).toBeNull();
  });
});

describe('elements inside elements', () => {
  test('a buffer made of two inverters works, and so does its contents list', () => {
    const { element } = combine(inverter());
    const pin = (label: string): string => element.pins.find((p) => p.label === label)!.id;
    const copy = (id: string): DigiNode => part(id, 'customComponent', { value: {}, subcircuitRef: element.id });
    const buffer: ProjectState = {
      nodes: [part('VIN', 'input', { value: 0 }), copy('a'), copy('b'), part('VOUT', 'output')],
      edges: [wire('VIN', `a/${pin('VIN')}`), wire(`a/${pin('VOUT')}`, `b/${pin('VIN')}`), wire(`b/${pin('VOUT')}`, 'VOUT')],
    };
    const { circuit, element: outer } = combine(buffer);
    expect([read(setInput(circuit, 'VIN', 0)), read(setInput(circuit, 'VIN', 1))]).toEqual([0, 1]);
    expect(elementsIn(circuit.nodes).map(({ id }) => id)).toEqual([outer.id, element.id]);
    expect(spiceParts(circuit, 'M')).toHaveLength(4);
  });

  test('an element that was put inside itself does not hang the simulator', () => {
    const { circuit, element, placed } = combine(inverter());
    saveElements([{ ...element, subcircuit: { ...element.subcircuit, nodes: [...element.subcircuit.nodes, { ...placed, id: 'self' }] } }]);
    expect(() => simulate(circuit.nodes, circuit.edges)).not.toThrow();
    expect(() => generateSpiceNetlist(circuit.nodes, circuit.edges)).not.toThrow();
  });
});

describe('analog parts', () => {
  const divider: ProjectState = {
    nodes: [part('VDD', 'vdd', { param: 6 }), part('r1', 'resistor', { param: 1000 }), part('r2', 'resistor', { param: 1000 }), part('r3', 'resistor', { param: 1000 }), part('gnd', 'ground')],
    edges: [wire('VDD/vdd', 'r1/a'), wire('r1/b', 'r2/a'), wire('r2/b', 'r3/a'), wire('r3/b', 'gnd/gnd')],
  };

  test('are solved together with the circuit around them', () => {
    const before = simulate(divider.nodes, divider.edges);
    const { circuit, element, placed } = combine(divider, new Set(['r1', 'r2']));
    const after = simulate(circuit.nodes, circuit.edges);
    const r3 = (nodes: DigiNode[]): number => nodes.find(({ id }) => id === 'r3')!.data.voltageDrop!;
    expect(r3(before)).toBeCloseTo(2);
    expect(r3(after)).toBeCloseTo(2);
    const open = element.pins.find(({ type }) => type === 'BIDIRECTIONAL')!;
    expect(after.find(({ id }) => id === placed.id)!.data.voltages![open.id]).toBeCloseTo(2);
  });

  test('come out in the netlists as real parts', () => {
    const { circuit } = combine(divider, new Set(['r1', 'r2']));
    expect(spiceParts(circuit, 'R')).toHaveLength(3);
    expect(JSON.stringify(exportNetlist(circuit.nodes, circuit.edges, 'x'))).not.toContain('customComponent');
  });
});

test('a latch keeps its state inside an element, once it has been set', () => {
  const latch: ProjectState = {
    nodes: [part('S', 'input', { value: 0 }), part('R', 'input', { value: 0 }), part('q', 'norGate'), part('nq', 'norGate'), part('VOUT', 'output')],
    edges: [
      { id: '1', source: 'R', target: 'q', targetHandle: 'a' },
      { id: '2', source: 'nq', target: 'q', targetHandle: 'b' },
      { id: '3', source: 'S', target: 'nq', targetHandle: 'a' },
      { id: '4', source: 'q', target: 'nq', targetHandle: 'b' },
      { id: '5', source: 'q', target: 'VOUT' },
    ],
  };
  let { circuit } = combine(latch);
  const put = (label: string, value: 0 | 1): unknown => {
    circuit = setInput(circuit, label, value);
    circuit = { ...circuit, nodes: simulate(circuit.nodes, circuit.edges) };
    return read(circuit);
  };
  put('S', 1);
  expect(put('S', 0)).toBe(1);
  put('R', 1);
  expect(put('R', 0)).toBe(0);
});

test('an element that was edited loses the pins, and the wires, of removed symbols', () => {
  const { circuit, element, placed } = combine(inverter());
  const without = withContents(element, {
    nodes: [...element.subcircuit.nodes.filter(({ type }) => type !== 'output'), part('new', 'input', { label: 'EN' })],
    edges: element.subcircuit.edges,
  });
  expect(without.pins.map(({ label }) => label).sort()).toEqual(['EN', 'GND', 'VDD', 'VIN']);
  saveElements([without]);
  expect(dropLostWires(circuit).edges).toHaveLength(3);
  expect(levelAt(placed, 's:gone')).toBe('Z');
});

test('a circuit brings its elements to a browser that does not have them', () => {
  const { circuit } = combine(inverter());
  const brought = elementsIn(circuit.nodes);
  localStorage.clear();
  expect(detectCircuitIssues(circuit.nodes, circuit.edges).map(({ type }) => type)).toContain('missing_element');
  adoptElements(brought);
  expect(read(setInput(circuit, 'VIN', 0))).toBe(1);
});
