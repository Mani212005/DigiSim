/**
 * @file Assistant.test.tsx
 * @description Checks that the assistant's circuits do what they are said to, and that it predicts nothing.
 */

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Assistant } from './Assistant';
import { simulate } from '../../logic/simulation';
import type { DigiNode, SampleCircuit } from '../../types';

/** Click a circuit and return what is opened. */
function choose(name: RegExp): SampleCircuit {
  const onOpen = jest.fn();
  render(<Assistant onClose={jest.fn()} onOpen={onOpen} />);
  fireEvent.click(screen.getByRole('button', { name }));
  return onOpen.mock.calls[0][0];
}

const outputOf = ({ nodes, edges }: SampleCircuit, inputs: number[]): unknown => {
  const values = [...inputs];
  const driven = nodes.map((node): DigiNode => (node.type === 'input' ? { ...node, data: { ...node.data, value: values.shift() as 0 | 1 } } : node));
  return simulate(driven, edges).find(({ type }) => type === 'output')!.data.value;
};

test('the inverter is made of transistors and inverts', () => {
  const circuit = choose(/^CMOS inverter/);
  expect(circuit.nodes.map(({ type }) => type)).toEqual(expect.arrayContaining(['pmos', 'nmos']));
  expect([0, 1].map((value) => outputOf(circuit, [value]))).toEqual([1, 0]);
});

test('the divider halves its supply', () => {
  const { nodes, edges } = choose(/^Voltage divider/);
  const lower = simulate(nodes, edges).find(({ data }) => data.label === 'R2')!;
  expect(lower.data.voltageDrop).toBeCloseTo(2.5, 4);
});

test('the NAND gate is 0 only for two ones', () => {
  const circuit = choose(/^NAND gate/);
  expect([[0, 0], [0, 1], [1, 0], [1, 1]].map((inputs) => outputOf(circuit, inputs))).toEqual([1, 1, 1, 0]);
});

test('the widths are called a rule of thumb, and there is nothing to arrange without parts', () => {
  render(<Assistant onClose={jest.fn()} onOpen={jest.fn()} />);
  expect(screen.getByText(/rule of thumb/)).toBeInTheDocument();
  const row = screen.getByRole('row', { name: /^180 nm/ });
  expect(within(row).getAllByRole('cell').map(({ textContent }) => textContent)).toEqual(['1.8 µm', '5.4 µm']);
  expect(screen.queryByText(/predict|delay|gain|AI/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Arrange' })).toBeDisabled();
});
