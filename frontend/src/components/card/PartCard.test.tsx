/**
 * @file PartCard.test.tsx
 * @description The card says what a part does from solved values only, and changes its values.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { valueAt, shareOf, FIELDS } from './fields';
import { PartCard } from './PartCard';

const updateNodeData = jest.fn();
beforeEach(() => updateNodeData.mockClear());
const part = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({ id, type, position: { x: 0, y: 0 }, data: { label: id, value: 0, ...data } });
const show = (node: DigiNode, others: DigiNode[] = [], edges: DigiEdge[] = []): ReturnType<typeof render> =>
  render(<PartCard node={node} nodes={[node, ...others]} edges={edges} updateNodeData={updateNodeData} />);

test('a resistor says the solved voltage and current', () => {
  show(part('R1', 'resistor', { param: 1000, voltageDrop: 2.5, current: 0.0025, voltages: { a: 2.5, b: 0 } }));
  expect(screen.getByText('2.5 V')).toBeInTheDocument();
  expect(screen.getByText(/across it\. 2\.5 mA flows through it/)).toBeInTheDocument();
});

test('a gate says its level and no invented voltage', () => {
  show(part('G1', 'andGate', { value: 1 }));
  expect(screen.getByText('Gives 1.')).toHaveClass('is-high');
  expect(screen.queryByText(/5(\.0+)? V/)).not.toBeInTheDocument();
});

test('says when a part is not simulated, and why', () => {
  show(part('C1', 'capacitor', { notSimulated: true, simWarning: 'Not simulated: capacitors are not solved yet' }));
  expect(screen.getByText('Not simulated.')).toBeInTheDocument();
  expect(screen.getByText(/Capacitors are not solved yet\./)).toBeInTheDocument();
  expect(screen.getAllByText(/Not simulated/)).toHaveLength(1);
});

test('a transistor tells from its gate whether it conducts, and has no made-up threshold', () => {
  const wire: DigiEdge = { id: 'w', source: 'A', sourceHandle: null, target: 'P1', targetHandle: 't:g' };
  show(part('P1', 'pmos'), [part('A', 'input', { value: 0 })], [wire]);
  expect(screen.getByText('On.')).toBeInTheDocument();
  expect(screen.getByText(/Gate is low, so it conducts\./)).toBeInTheDocument();
  expect(screen.getByText('Not solved')).toBeInTheDocument();
  expect(screen.getAllByText('No wire')).toHaveLength(2);
});

test('shows the solved working point of a transistor', () => {
  show(part('N1', 'nmos', { region: 'Triode', current: 0.0005, vth: 0.47, voltages: { d: 0.1, g: 5, s: 0 } }));
  expect(screen.getByText(/500 µA flows through it\. Triode region\./)).toBeInTheDocument();
  expect(screen.getByText('470 mV')).toBeInTheDocument();
});

test('a half typed number changes nothing until it is one', () => {
  show(part('R1', 'resistor', { param: 220 }));
  const field = screen.getByLabelText('Resistance for R1');
  fireEvent.change(field, { target: { value: '' } });
  fireEvent.change(field, { target: { value: '0' } });
  expect(updateNodeData).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: '330' } });
  expect(updateNodeData).toHaveBeenCalledWith('R1', { param: 330 });
  fireEvent.blur(field);
  expect(field).toHaveValue(220);
});

test('renames a part, and sets the process and the bulk of a transistor', () => {
  show(part('N1', 'nmos'));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'M1' } });
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'M\n2' } });
  fireEvent.click(screen.getByText('28 nm'));
  fireEvent.click(screen.getByRole('checkbox', { hidden: true }));
  expect(updateNodeData.mock.calls).toEqual([['N1', { label: 'M1' }], ['N1', { label: 'M 2' }], ['N1', { techNode: '28nm' }], ['N1', { autoBulk: false }]]);
});

test('a ready-made cell shows its sizes', () => {
  show(part('X1', 'subckt', { cellName: 'INVERTER', params: { W_p: 2.4 } }));
  fireEvent.change(screen.getByLabelText('W_p of X1'), { target: { value: '3' } });
  expect(updateNodeData).toHaveBeenCalledWith('X1', { params: { W_p: 3 } });
});

test('the slider for resistance is even in tens and thousands', () => {
  const [field] = FIELDS.resistor;
  expect(shareOf(field, 1000)).toBeCloseTo(0.5);
  expect(valueAt(field, 0.5)).toBe(1000);
  expect(valueAt(FIELDS.nmos[0], 0)).toBe(0.2);
});

test('an undriven gate is the one reason for no answer', () => {
  show(part('N1', 'nmos', { simWarning: 'Not simulated: nothing drives the gate of N1, so it is not known whether it conducts' }));
  expect(screen.getByText('Nothing drives the gate.')).toBeInTheDocument();
  expect(screen.queryByText(/No answer|Not simulated|not known/)).not.toBeInTheDocument();
});
