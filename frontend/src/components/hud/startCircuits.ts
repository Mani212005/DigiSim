/**
 * @file startCircuits.ts
 * @description The small circuits the assistant can place.
 */

import type { SampleCircuit } from '../../types';

/** What both transistors of the inverter share. */
const fet = { techNode: '180nm' as const, length: 0.18, nf: 1, autoBulk: true };

export const START_CIRCUITS: SampleCircuit[] = [
  {
    id: 'inverter',
    title: 'CMOS inverter',
    description: 'One transistor pulls the output up, the other down.',
    nodes: [
      { id: 'syn-in', position: { x: 100, y: 200 }, type: 'input', data: { label: 'IN', value: 0 } },
      { id: 'syn-vdd', position: { x: 320, y: 0 }, type: 'vdd', data: { label: 'VDD', param: 1.8 } },
      { id: 'syn-p', position: { x: 320, y: 120 }, type: 'pmos', data: { label: 'MP', width: 2.4, ...fet } },
      { id: 'syn-n', position: { x: 320, y: 280 }, type: 'nmos', data: { label: 'MN', width: 1.2, ...fet } },
      { id: 'syn-gnd', position: { x: 340, y: 440 }, type: 'ground', data: { label: 'GND' } },
      { id: 'syn-out', position: { x: 560, y: 200 }, type: 'output', data: { label: 'OUT' } },
    ],
    edges: [
      { id: 'syn-e1', source: 'syn-in', target: 'syn-p', targetHandle: 't:g' },
      { id: 'syn-e2', source: 'syn-in', target: 'syn-n', targetHandle: 't:g' },
      { id: 'syn-e3', source: 'syn-vdd', sourceHandle: 's:vdd', target: 'syn-p', targetHandle: 't:s' },
      { id: 'syn-e5', source: 'syn-n', sourceHandle: 's:s', target: 'syn-gnd', targetHandle: 't:gnd' },
      { id: 'syn-e6', source: 'syn-p', sourceHandle: 's:d', target: 'syn-out' },
      { id: 'syn-e7', source: 'syn-n', sourceHandle: 's:d', target: 'syn-out' },
    ],
  },
  {
    id: 'divider',
    title: 'Voltage divider',
    description: 'Two equal resistors halve the voltage.',
    nodes: [
      { id: 'div-v', position: { x: 100, y: 200 }, type: 'vsource', data: { label: 'V1', param: 5 } },
      { id: 'div-r1', position: { x: 320, y: 100 }, type: 'resistor', data: { label: 'R1', param: 1000 } },
      { id: 'div-r2', position: { x: 540, y: 200 }, type: 'resistor', data: { label: 'R2', param: 1000 } },
      { id: 'div-gnd', position: { x: 320, y: 340 }, type: 'ground', data: { label: 'GND' } },
    ],
    edges: [
      { id: 'div-e1', source: 'div-v', sourceHandle: 's:pos', target: 'div-r1', targetHandle: 't:a' },
      { id: 'div-e2', source: 'div-r1', sourceHandle: 's:b', target: 'div-r2', targetHandle: 't:a' },
      { id: 'div-e3', source: 'div-r2', sourceHandle: 's:b', target: 'div-gnd', targetHandle: 't:gnd' },
      { id: 'div-e4', source: 'div-v', sourceHandle: 's:neg', target: 'div-gnd', targetHandle: 't:gnd' },
    ],
  },
  {
    id: 'nand',
    title: 'NAND gate',
    description: '0 only when both inputs are 1.',
    nodes: [
      { id: 'nand-1', position: { x: 100, y: 100 }, type: 'input', data: { label: 'A', value: 1 } },
      { id: 'nand-2', position: { x: 100, y: 220 }, type: 'input', data: { label: 'B', value: 1 } },
      { id: 'nand-3', position: { x: 320, y: 160 }, type: 'nandGate', data: { label: 'NAND', value: 0 } },
      { id: 'nand-4', position: { x: 540, y: 160 }, type: 'output', data: { label: 'Y', value: 0 } },
    ],
    edges: [
      { id: 'nand-e1', source: 'nand-1', target: 'nand-3', targetHandle: 'a' },
      { id: 'nand-e2', source: 'nand-2', target: 'nand-3', targetHandle: 'b' },
      { id: 'nand-e3', source: 'nand-3', target: 'nand-4' },
    ],
  },
];
