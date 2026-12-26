/**
 * @file halfAdder.ts
 * @description The circuit a new visitor finds on the canvas: whole, wired and with a lamp that is on.
 */

import type { ProjectState } from '../../types';
import { JUNCTION, JUNCTION_SIZE } from '../../logic/wiring/pins';

/** Each input runs straight to one gate and branches off to the other. */
const branch = (id: string, x: number, y: number): ProjectState['nodes'][number] => ({
  id,
  type: JUNCTION,
  position: { x: x - JUNCTION_SIZE / 2, y: y - JUNCTION_SIZE / 2 },
  data: { label: '' },
});

export const HALF_ADDER: ProjectState = {
  nodes: [
    { id: 'half-a', type: 'input', position: { x: 0, y: -7.9 }, data: { label: 'A', value: 1 } },
    { id: 'half-b', type: 'input', position: { x: 0, y: 175.9 }, data: { label: 'B', value: 0 } },
    branch('half-at-a', 150, 27.6),
    branch('half-at-b', 210, 211.4),
    { id: 'half-xor', type: 'xorGate', position: { x: 300, y: 0 }, data: { label: 'XOR', value: 1 } },
    { id: 'half-and', type: 'andGate', position: { x: 300, y: 150 }, data: { label: 'AND', value: 0 } },
    { id: 'half-sum', type: 'output', position: { x: 520, y: 7 }, data: { label: 'Sum', value: 1 } },
    { id: 'half-carry', type: 'output', position: { x: 520, y: 157 }, data: { label: 'Carry', value: 0 } },
  ],
  edges: [
    { id: 'half-1', source: 'half-a', target: 'half-at-a', targetHandle: 't:dot' },
    { id: 'half-2', source: 'half-at-a', sourceHandle: 's:dot', target: 'half-xor', targetHandle: 'a' },
    { id: 'half-3', source: 'half-at-a', sourceHandle: 's:dot', target: 'half-and', targetHandle: 'a' },
    { id: 'half-4', source: 'half-b', target: 'half-at-b', targetHandle: 't:dot' },
    { id: 'half-5', source: 'half-at-b', sourceHandle: 's:dot', target: 'half-and', targetHandle: 'b' },
    { id: 'half-6', source: 'half-at-b', sourceHandle: 's:dot', target: 'half-xor', targetHandle: 'b' },
    { id: 'half-7', source: 'half-xor', target: 'half-sum' },
    { id: 'half-8', source: 'half-and', target: 'half-carry' },
  ],
};
