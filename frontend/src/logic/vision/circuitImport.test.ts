/**
 * @file circuitImport.test.ts
 * @description Verifies detector exports become electrically correct DigiSim canvas graphs.
 */

import { STANDARD_CELL_DEFS } from '../library/standardCells';
import type { CircuitComponent, CircuitNodeType, TracedCircuitExport } from '../../types';
import { ANALOG_DEFAULT_DATA } from '../analogDefaults';
import { buildDetectedCircuit } from './circuitImport';

/**
 * Make a detected component for an import fixture.
 * @param id - Detector instance id
 * @param type - Detector node type
 * @param label - Display label, possibly from OCR
 * @returns A minimal detected symbol
 */
function symbol(id: string, type: CircuitNodeType, label = id): CircuitComponent {
  return { id, type, label, x: 24, y: 56, confidence: 0.91 };
}

/**
 * Create a schema 2 export with nets and the legacy fallback list.
 * @param components - Detected symbols
 * @param nets - Terminal membership for each net
 * @returns A traced detection payload
 */
function traced(components: CircuitComponent[], nets: string[][]): TracedCircuitExport {
  return {
    status: 'ok',
    schema_version: 2,
    image: { width: 640, height: 480 },
    components,
    detections: [],
    warnings: [],
    edges: [],
    connections: [{ from: 'in', to: 'out', fromPort: 'output', toPort: null }],
    nets: nets.map((pins, index) => ({ id: `n${index}`, label: null, pins })),
  };
}

/**
 * Make a fresh id allocator for one test import.
 * @returns A callback that yields canvas ids
 */
function freshIds(): () => string {
  let id = 0;
  return () => `canvas-${++id}`;
}

describe('buildDetectedCircuit', () => {
  it('imports schema 2 terminals across MOSFETs, supply rails and I/O', () => {
    const payload = traced([
      symbol('in', 'input', 'ENABLE'),
      symbol('pm', 'pmos'),
      symbol('nm', 'nmos'),
      symbol('out', 'output', 'Y'),
      symbol('vdd', 'vsource'),
      symbol('gnd', 'ground'),
    ], [
      ['in:out', 'pm:g', 'nm:g'],
      ['pm:d', 'nm:d', 'out:a'],
      ['vdd:pos', 'pm:s', 'pm:b'],
      ['gnd:gnd', 'nm:s', 'vdd:neg'],
    ]);
    const { nodes, edges } = buildDetectedCircuit(payload, freshIds(), []);
    expect(nodes.map(({ type }) => type)).toEqual(['input', 'pmos', 'nmos', 'output', 'vsource', 'ground']);
    expect(nodes[0].data).toMatchObject({ label: 'ENABLE', detectionConfidence: 0.91 });
    expect(nodes[0].position).toEqual({ x: 24, y: 56 });
    expect(nodes[1].data.autoBulk).toBe(false);
    expect(nodes[2].data.autoBulk).toBe(true);

    expect(edges.map(({ source, sourceHandle, target, targetHandle }) =>
      [source, sourceHandle, target, targetHandle],
    )).toEqual([
      ['canvas-1', null, 'canvas-2', 't:g'],
      ['canvas-1', null, 'canvas-3', 't:g'],
      ['canvas-2', 's:d', 'canvas-3', 't:d'],
      ['canvas-2', 's:d', 'canvas-4', null],
      ['canvas-5', 's:pos', 'canvas-2', 't:s'],
      ['canvas-5', 's:pos', 'canvas-2', 't:b'],
      ['canvas-6', 's:gnd', 'canvas-3', 't:s'],
      ['canvas-6', 's:gnd', 'canvas-5', 't:neg'],
    ]);
    expect(new Set(edges.map(({ id }) => id)).size).toBe(edges.length);
  });

  it('seeds the palette defaults on imported analog nodes and keeps detected labels', () => {
    const payload = traced([
      symbol('clk', 'clockSource', 'CLK'),
      symbol('r', 'resistor'),
      symbol('q', 'bjtNpn', 'Q7'),
      symbol('nm', 'nmos'),
    ], []);
    const { nodes } = buildDetectedCircuit(payload, freshIds(), []);
    expect(nodes[0].data).toMatchObject({ ...ANALOG_DEFAULT_DATA.clockSource, label: 'CLK' });
    expect(nodes[0].data.param).toBe(10);
    expect(nodes[1].data).toMatchObject({ param: 220, value: 0 });
    expect(nodes[2].data).toMatchObject({ param: 100, label: 'Q7' });
    expect(nodes[3].data).toMatchObject({ techNode: '180nm', width: 1.2, length: 0.18, nf: 1, autoBulk: true });
  });

  it('uses the exported pin map for a seeded cell and keeps the default port handles', () => {
    const payload = traced([
      symbol('in', 'input'),
      {
        ...symbol('gate', 'notGate'),
        library_cell: { id: 'std-not', pins: { a: 'in', out: 'out' } },
      },
      symbol('out', 'output'),
    ], [['in:out', 'gate:a'], ['gate:out', 'out:a']]);

    const { nodes, edges } = buildDetectedCircuit(payload, freshIds(), STANDARD_CELL_DEFS);
    expect(nodes[1]).toMatchObject({ type: 'customComponent', data: { subcircuitRef: 'std-not' } });
    expect(edges.map(({ sourceHandle, targetHandle }) => [sourceHandle, targetHandle])).toEqual([
      [null, 't:in'],
      ['s:out', null],
    ]);
  });

  it('keeps legacy connections and uses seeded cells when available', () => {
    const payload = {
      status: 'ok' as const,
      detections: [],
      components: [symbol('in', 'input'), symbol('gate', 'nandGate'), symbol('xn', 'xnorGate')],
      connections: [
        { from: 'in', to: 'gate', fromPort: 'output' as const, toPort: 'b' as const },
        { from: 'gate', to: 'xn', fromPort: 'output' as const, toPort: 'a' as const },
      ],
    };

    const { nodes, edges } = buildDetectedCircuit(payload, freshIds(), STANDARD_CELL_DEFS);
    expect(nodes.map(({ type }) => type)).toEqual(['input', 'customComponent', 'xnorGate']);
    expect(nodes[1].data.subcircuitRef).toBe('std-nand');
    expect(edges.map(({ sourceHandle, targetHandle }) => [sourceHandle, targetHandle])).toEqual([
      [null, 't:b'],
      ['s:out', 'a'],
    ]);

    const fallback = buildDetectedCircuit(payload, freshIds(), []);
    expect(fallback.nodes[1].type).toBe('nandGate');
    expect(fallback.edges[0].targetHandle).toBe('b');
  });

  it('re-roots nets after a drop and retains the compatible terminals of a corrected MOSFET', () => {
    const payload = traced([
      symbol('false-positive', 'nmos'),
      symbol('mos', 'pmos'),
      symbol('out', 'output'),
    ], [['false-positive:d', 'mos:d', 'out:a']]);
    const { nodes, edges } = buildDetectedCircuit(payload, freshIds(), STANDARD_CELL_DEFS, [
      { id: 'false-positive', type: 'nmos', keep: false },
      { id: 'mos', type: 'nmos', keep: true },
    ]);
    expect(nodes.map(({ type }) => type)).toEqual(['nmos', 'output']);
    expect(edges).toEqual([
      expect.objectContaining({ source: 'canvas-1', sourceHandle: 's:d', target: 'canvas-2', targetHandle: null }),
    ]);
  });

  it('remaps a corrected gate to its new cell and omits the removed second input', () => {
    const payload = traced([
      symbol('a', 'input'),
      symbol('b', 'input'),
      { ...symbol('gate', 'nandGate'), library_cell: { id: 'std-nand', pins: { a: 'a', b: 'b', out: 'out' } } },
      symbol('out', 'output'),
    ], [['a:out', 'gate:a'], ['b:out', 'gate:b'], ['gate:out', 'out:a']]);
    const { nodes, edges } = buildDetectedCircuit(payload, freshIds(), STANDARD_CELL_DEFS, [
      { id: 'gate', type: 'notGate', keep: true },
    ]);
    expect(nodes[2].data).toMatchObject({ subcircuitRef: 'std-not', label: 'NOT', detectionConfidence: 0.91 });
    expect(edges.map(({ sourceHandle, targetHandle }) => [sourceHandle, targetHandle])).toEqual([
      [null, 't:in'],
      ['s:out', null],
    ]);
  });
});
