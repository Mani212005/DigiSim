/**
 * @file TableSheet.test.tsx
 * @description The table shows the solved cases, marks the one that holds, and in a larger circuit only
 * the inputs that reach the chosen output.
 */

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { DigiEdge, DigiNode } from '../../types';
import { inputsReaching } from './cases';
import { TableSheet } from './TableSheet';

const part = (id: string, type: string, value: 0 | 1 = 0): DigiNode => ({ id, type, position: { x: 0, y: 0 }, data: { label: id, value } });
const wire = (source: string, target: string, targetHandle: string | null = null, sourceHandle: string | null = null): DigiEdge => ({ id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle });
const gate = (id: string, type: string, a: string, b: string): [DigiNode, DigiEdge[]] => [part(id, type), [wire(a, id, 'a'), wire(b, id, 'b')]];

const rows = (): string[] => screen.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').map(({ textContent }) => textContent).join(' '));

test('every case of a small circuit, with the current one marked', () => {
  const onSetInput = jest.fn();
  const [and, wires] = gate('G', 'andGate', 'A', 'B');
  render(<TableSheet nodes={[part('A', 'input', 1), part('B', 'input'), and, part('Y', 'output')]} edges={[...wires, wire('G', 'Y')]} onSetInput={onSetInput} />);
  expect(rows()).toEqual(['0 0 0', '0 1 0', '1 0 0', '1 1 1']);
  const all = screen.getAllByRole('row');
  expect(all.map((row) => row.getAttribute('aria-current'))).toEqual([null, null, null, 'true', null]);

  fireEvent.click(all[4]);
  expect(onSetInput.mock.calls).toEqual([['B', 1]]);
});

describe('a larger circuit', () => {
  const inputs = ['A1', 'A2', 'A3', 'A4', 'EN'];
  const gates = [1, 2, 3, 4].map((nth) => gate(`G${nth}`, 'andGate', `A${nth}`, 'EN'));
  const nodes = [...inputs.map((id) => part(id, 'input')), ...gates.map(([node]) => node), ...[1, 2, 3, 4].map((nth) => part(`Y${nth}`, 'output'))];
  const edges = [...gates.flatMap(([, wires]) => wires), ...[1, 2, 3, 4].map((nth) => wire(`G${nth}`, `Y${nth}`))];

  test('shows one output at a time with the inputs that reach it', () => {
    render(<TableSheet nodes={nodes} edges={edges} onSetInput={jest.fn()} />);
    expect(screen.getAllByRole('columnheader').map(({ textContent }) => textContent)).toEqual(['A1', 'EN', 'Y1']);
    fireEvent.click(screen.getByRole('button', { name: 'Y3' }));
    expect(screen.getAllByRole('columnheader').map(({ textContent }) => textContent)).toEqual(['A3', 'EN', 'Y3']);
    expect(rows()).toEqual(['0 0 0', '0 1 0', '1 0 0', '1 1 1']);
  });
});

test('says how many inputs have no column', () => {
  const nodes = ['A', 'B', 'C', 'D', 'E'].map((id) => part(id, 'input'));
  const chain = [gate('G1', 'orGate', 'A', 'B'), gate('G2', 'orGate', 'G1', 'C'), gate('G3', 'orGate', 'G2', 'D'), gate('G4', 'orGate', 'G3', 'E')];
  render(<TableSheet nodes={[...nodes, ...chain.map(([node]) => node), part('Y', 'output')]} edges={[...chain.flatMap(([, wires]) => wires), wire('G4', 'Y')]} onSetInput={jest.fn()} />);
  expect(rows()).toHaveLength(16);
  expect(screen.getByText('Y depends on 5 inputs. The other one stays as it is now.')).toBeInTheDocument();
});

test('an input reaches through a transistor by its gate, but not out of one', () => {
  const nodes = [part('A', 'input'), part('B', 'input'), part('N1', 'nmos'), part('N2', 'nmos'), part('VSS', 'ground'), part('Y', 'output'), part('Z', 'output')];
  const edges = [
    wire('A', 'N1', 't:g'), wire('VSS', 'N1', 't:s'), wire('N1', 'Y', null, 's:d'),
    // N2 only listens to the wire of Y.
    wire('N1', 'N2', 't:g', 's:d'), wire('B', 'N2', 't:s'), wire('N2', 'Z', null, 's:d'),
  ];
  expect(Array.from(inputsReaching('Y', nodes, edges))).toEqual(['A']);
  expect(Array.from(inputsReaching('Z', nodes, edges)).sort()).toEqual(['A', 'B']);
});

test('without a circuit it says what to do', () => {
  render(<TableSheet nodes={[part('A', 'input')]} edges={[]} onSetInput={jest.fn()} />);
  expect(screen.getByText('Wire an input to an output to see every case.')).toBeInTheDocument();
});
