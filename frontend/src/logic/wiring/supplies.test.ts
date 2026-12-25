/**
 * @file supplies.test.ts
 * @description Tests for the one-pin supply symbol: shared names, every solver, and the netlists.
 */

import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { detectCircuitIssues } from '../../components/hud/CircuitHealthBar';
import { exportNetlist, parseNetlist, placeNetlist } from '../netlistIO';
import { runSimulation, simulate, solveAnalogIsland } from '../simulation';
import { generateSpectreNetlist, generateSpiceNetlist } from '../simulation/netlistSpice';
import { solveCircuit } from '../simulation/solveReport';
import { changePart, unifySupplies } from './supplies';

const part = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, ...data },
});
const wire = (source: string, sourceHandle: string | null, target: string, targetHandle: string | null): DigiEdge => ({
  id: `${source}${sourceHandle}-${target}${targetHandle}`,
  source,
  sourceHandle,
  target,
  targetHandle,
});

const FET = { techNode: '180nm' as const, width: 1.2, length: 0.18, nf: 1, autoBulk: true };
const inverter = (vin: 0 | 1, supply: Partial<NodeData> = { label: 'VDD', param: 5 }): { nodes: DigiNode[]; edges: DigiEdge[] } => ({
  nodes: [
    part('vin', 'input', { value: vin, label: 'VIN' }),
    part('vdd', 'vdd', supply),
    part('p', 'pmos', FET),
    part('n', 'nmos', FET),
    part('gnd', 'ground'),
    part('vout', 'output', { label: 'VOUT' }),
  ],
  edges: [
    wire('vin', null, 'p', 't:g'),
    wire('vin', null, 'n', 't:g'),
    wire('vdd', 's:vdd', 'p', 't:s'),
    wire('p', 's:d', 'n', 't:d'),
    wire('p', 's:d', 'vout', null),
    wire('n', 's:s', 'gnd', 't:gnd'),
  ],
});

const volts = (nodes: DigiNode[]): (number | undefined)[] => nodes.map(({ data }) => data.param);

describe('symbols with one name', () => {
  const nodes = [
    part('1', 'vdd', { label: 'VDD', param: 5 }),
    part('2', 'vdd', { label: 'vdd ', param: 5 }),
    part('3', 'vdd', { label: 'VCC', param: 3.3 }),
  ];

  test('share a new voltage, whichever is edited', () => {
    expect(volts(changePart(nodes, '1', { param: 1.8 }))).toEqual([1.8, 1.8, 3.3]);
    expect(volts(changePart(nodes, '2', { param: 1.8 }))).toEqual([1.8, 1.8, 3.3]);
  });

  test('a renamed symbol takes the voltage of the name it joins', () => {
    expect(volts(changePart(nodes, '3', { label: 'VDD' }))).toEqual([5, 5, 5]);
    expect(volts(changePart(nodes, '1', { label: 'VCC' }))).toEqual([3.3, 5, 3.3]);
  });

  test('a new symbol joins the others, and nothing changes needlessly', () => {
    expect(volts(unifySupplies([...changePart(nodes, '1', { param: 1.8 }), part('4', 'vdd', { label: 'VDD', param: 5 })]))).toEqual([
      1.8, 1.8, 3.3, 1.8,
    ]);
    expect(unifySupplies(nodes)).toBe(nodes);
  });
});

describe('transistor logic', () => {
  test.each([
    [0, 1],
    [1, 0],
  ] as const)('an inverter on a supply symbol turns %i into %i', (vin, vout) => {
    const { nodes, edges } = inverter(vin);
    expect(simulate(nodes, edges).find(({ id }) => id === 'vout')!.data.value).toBe(vout);
    expect(solveCircuit(nodes, edges)).toEqual({ status: 'ok', logic_values: { vin, vout } });
    expect(detectCircuitIssues(nodes, edges)).toEqual([]);
  });

  test('a supply of 0 V, such as VSS, is a low level', () => {
    const { nodes, edges } = inverter(1);
    const result = simulate(
      nodes.map((node) => (node.id === 'gnd' ? part('gnd', 'vdd', { label: 'VSS', param: 0 }) : node)),
      edges.map((edge) => (edge.target === 'gnd' ? { ...edge, targetHandle: 't:vdd' } : edge))
    );
    expect(result.find(({ id }) => id === 'vout')!.data.value).toBe(0);
  });

  test('a gate input tied to a supply is high, and to ground low', () => {
    const run = (type: string, handle: string): unknown =>
      runSimulation(
        [part('rail', type, { param: 5 }), part('g', 'notGate'), part('o', 'output')],
        [wire('rail', handle, 'g', 'a'), wire('g', null, 'o', null)]
      ).find(({ id }) => id === 'o')!.data.value;
    expect(run('vdd', 's:vdd')).toBe(0);
    expect(run('ground', 's:gnd')).toBe(1);
  });
});

describe('voltages and currents', () => {
  const load = (id: string): DigiNode => part(id, 'resistor', { param: 1000 });

  test('the return to ground is implicit', () => {
    const result = simulate(
      [part('vdd', 'vdd', { param: 5 }), load('r1'), load('r2'), part('gnd', 'ground')],
      [wire('vdd', 's:vdd', 'r1', 't:a'), wire('r1', 's:b', 'r2', 't:a'), wire('r2', 's:b', 'gnd', 't:gnd')]
    );
    expect(result[2].data.voltages!.a).toBeCloseTo(2.5);
    expect(result[0].data.current).toBeCloseTo(0.0025);
    expect(result.some(({ data }) => data.notSimulated)).toBe(false);
  });

  test('two symbols of one name feed their own loads, also when they are wired together', () => {
    const nodes = [part('v1', 'vdd', { label: 'VDD', param: 5 }), part('v2', 'vdd', { label: 'VDD', param: 5 }), load('r1'), load('r2'), part('gnd', 'ground')];
    const edges = [
      wire('v1', 's:vdd', 'r1', 't:a'),
      wire('v2', 's:vdd', 'r2', 't:a'),
      wire('r1', 's:b', 'gnd', 't:gnd'),
      wire('r2', 's:b', 'gnd', 't:gnd'),
    ];
    for (const wires of [edges, [...edges, wire('v1', 's:vdd', 'v2', 't:vdd')]]) {
      const solved = solveAnalogIsland(nodes, wires);
      expect(solved.get('v1')!.current).toBeCloseTo(0.005);
      expect(solved.get('r2')!.current).toBeCloseTo(0.005);
    }
  });

  test('a contradiction is reported, not answered', () => {
    const nodes = [part('v1', 'vdd', { label: 'VDD', param: 5 }), part('v2', 'vdd', { label: 'VDD', param: 3.3 }), load('r1')];
    const edges = [wire('v1', 's:vdd', 'r1', 't:a'), wire('v2', 's:vdd', 'r1', 't:b')];
    expect(solveAnalogIsland(nodes, edges).get('r1')!.unsolved).toBe('VDD is given as both 5 V and 3.3 V');
    expect(solveCircuit(nodes, edges)).toMatchObject({ status: 'error' });
    const shorted = [part('v1', 'vdd', { param: 5 }), part('g', 'ground')];
    expect(solveAnalogIsland(shorted, [wire('v1', 's:vdd', 'g', 't:gnd')]).get('v1')!.unsolved).toBeDefined();
  });
});

describe('netlists', () => {
  test('SPICE and Spectre name the net after the supply and drive it once', () => {
    const { nodes, edges } = inverter(1, { label: 'VDD', param: 3.3 });
    const twice = [...nodes, part('vdd2', 'vdd', { label: 'VDD', param: 3.3 }), part('r', 'resistor', { param: 100 })];
    const wires = [...edges, wire('vdd2', 's:vdd', 'r', 't:a')];
    const spice = generateSpiceNetlist(twice, wires);
    expect(spice.match(/^V\d.*$/gm)).toEqual([expect.stringMatching(/^V1 N\d+ 0 DC 3.3 ; VIN$/), 'V2 VDD 0 DC 3.3 ; VDD']);
    const [, drain, gate] = /^M_PMOS1 (N\d+) (N\d+) VDD VDD PMOS180/m.exec(spice)!;
    expect(spice).toContain(`M_NMOS1 ${drain} ${gate} 0 0 NMOS180`);
    expect(spice).toContain(`* Output VOUT is net ${drain}`);
    expect(spice).toMatch(/^R1 VDD N\d+ 100/m);
    const spectre = generateSpectreNetlist(twice, wires);
    expect(spectre.match(/\(VDD 0\) vsource dc=3.3/g)).toHaveLength(1);
    expect(spectre).toContain('VDD VDD) pmos180');
  });

  test('a JSON netlist comes back with the same voltage, terminals and result', () => {
    const { nodes, edges } = inverter(0, { label: 'VDD', param: 3.3 });
    const parsed = parseNetlist(JSON.parse(JSON.stringify(exportNetlist(nodes, edges, 'Inverter'))));
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    let id = 1;
    const circuit = placeNetlist({ nodes: [], edges: [] }, parsed, () => `${id++}`);
    expect(circuit.nodes.find(({ type }) => type === 'vdd')!.data.param).toBe(3.3);
    expect(simulate(circuit.nodes, circuit.edges).find(({ type }) => type === 'output')!.data.value).toBe(1);
  });
});
