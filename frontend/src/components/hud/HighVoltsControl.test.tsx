/**
 * @file HighVoltsControl.test.tsx
 * @description Tests when the voltage of a logic 1 is shown, and how it is changed.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { part } from '../../logic/simulation/flipFlops.fixture';
import { highVolts } from '../../logic/wiring/highVolts';
import type { DigiNode } from '../../types';
import { HighVoltsControl } from './HighVoltsControl';

const circuit = [part('A', 'input'), part('g', 'notGate'), part('r', 'resistor', { param: 220 })];

const show = (nodes: DigiNode[]): jest.Mock => {
  const onChange = jest.fn();
  render(<HighVoltsControl nodes={nodes} onChange={onChange} />);
  return onChange;
};

test('is not there for a circuit of gates alone, or of analog parts alone', () => {
  show(circuit.slice(0, 2));
  show(circuit.slice(2));
  expect(screen.queryByText(/Gates drive/)).toBeNull();
});

test('starts at 5 V, and passes a new voltage on once it was typed', () => {
  const onChange = show(circuit);
  const input = screen.getByLabelText<HTMLInputElement>(/Gates drive/);
  expect(input.value).toBe('5');
  fireEvent.change(input, { target: { value: '3.3' } });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.blur(input);
  expect(highVolts(onChange.mock.calls[0][0])).toBe(3.3);
});

test('does not take a voltage that makes no sense', () => {
  const onChange = show(circuit);
  const input = screen.getByLabelText<HTMLInputElement>(/Gates drive/);
  for (const value of ['', '0', '-3', '900']) {
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
    expect(input.value).toBe('5');
  }
  expect(onChange).not.toHaveBeenCalled();
});

test('shows the voltage of the supply, which decides', () => {
  show([...circuit, part('v', 'vdd', { label: 'VDD', param: 1.8 })]);
  expect(screen.getByText('Gates drive 1.8 V')).toBeTruthy();
  expect(screen.queryByRole('spinbutton')).toBeNull();
});
