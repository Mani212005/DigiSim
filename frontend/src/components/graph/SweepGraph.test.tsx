/**
 * @file SweepGraph.test.tsx
 * @description Output against input: starts with the obvious question, answers what the user asks instead, and says why there is no answer.
 */

import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Watched } from '../../logic/simulation/signalHistory';
import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { SweepGraph } from './SweepGraph';

const part = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({ id, type, position: { x: 0, y: 0 }, data: { label: id, value: 0, ...data } });
const wire = (source: string, sourceHandle: string | null, target: string, targetHandle: string | null): DigiEdge => ({ id: `${source}${sourceHandle}-${target}${targetHandle}`, source, sourceHandle, target, targetHandle });

const nodes = [
  part('VDD', 'vsource', { param: 5 }), part('VIN', 'vsource', { param: 0 }), part('GND', 'ground'), part('OUT', 'output'),
  part('P1', 'pmos', { techNode: '180nm', width: 2.4, length: 0.18 }), part('N1', 'nmos', { techNode: '180nm', width: 1.2, length: 0.18 }),
];
const edges = [
  wire('VDD', 's:pos', 'P1', 't:s'), wire('VDD', 's:neg', 'GND', 't:gnd'), wire('VIN', 's:pos', 'P1', 't:g'), wire('VIN', 's:pos', 'N1', 't:g'),
  wire('VIN', 's:neg', 'GND', 't:gnd'), wire('P1', 's:d', 'N1', 't:d'), wire('P1', 's:d', 'OUT', null), wire('N1', 's:s', 'GND', 't:gnd'),
];

function Sweep({ parts = nodes, wires = edges }: { parts?: DigiNode[]; wires?: DigiEdge[] }): React.ReactElement {
  const [measured, setMeasured] = useState<Watched>();
  return <SweepGraph nodes={parts} edges={wires} measured={measured} onMeasure={setMeasured} />;
}
const settle = (): void => act(() => void jest.advanceTimersByTime(200));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('an inverter starts with its output against the source on its gates', () => {
  render(<Sweep />);
  settle();
  expect(screen.getByLabelText('Change')).toHaveDisplayValue('VIN');
  expect(screen.getByLabelText('See')).toHaveDisplayValue('OUT');
  const curve = screen.getByRole('slider', { name: 'OUT against VIN' });
  fireEvent.keyDown(curve, { key: 'ArrowLeft' });
  expect(curve).toHaveAttribute('aria-valuetext', '0 V gives 5 V');
});

test('shows the current of a transistor, over the volts that were typed', () => {
  render(<Sweep />);
  fireEvent.change(screen.getByLabelText('See'), { target: { value: 'current N1' } });
  fireEvent.change(screen.getByLabelText(/^to/), { target: { value: '2' } });
  settle();
  const curve = screen.getByRole('slider', { name: 'N1 current against VIN' });
  expect(curve).toHaveAttribute('aria-valuemax', '2');
  fireEvent.keyDown(curve, { key: 'PageUp' });
  expect(curve.getAttribute('aria-valuetext')).toMatch(/A$/);
});

test('asks for two different voltages instead of drawing nothing', () => {
  render(<Sweep />);
  fireEvent.change(screen.getByLabelText(/^to/), { target: { value: '0' } });
  settle();
  expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Give two different voltages.');
  expect(screen.queryByRole('slider')).not.toBeInTheDocument();
});

test('shows the reason when the circuit cannot be swept', () => {
  render(<Sweep parts={[...nodes, part('INV', 'notGate')]} wires={[...edges, wire('P1', 's:d', 'INV', 'a')]} />);
  settle();
  expect(screen.getByText(/^INV is in this circuit/)).toBeInTheDocument();
});

test('says what is missing without a source or without wires', () => {
  const { rerender } = render(<Sweep parts={[part('R1', 'resistor')]} wires={[]} />);
  expect(screen.getByText(/needs a voltage source or an Input/)).toBeInTheDocument();
  rerender(<Sweep parts={[part('V1', 'vsource')]} wires={[]} />);
  expect(screen.getByText(/^Wire some parts/)).toBeInTheDocument();
});

test('two transistors with undriven gates have no curve, and one sentence says what to do', () => {
  const parts = [part('V1', 'vsource', { param: 5 }), part('N1', 'nmos', { width: 1.2, length: 0.18 }), part('P1', 'pmos', { width: 2.4, length: 0.18 })];
  render(<Sweep parts={parts} wires={[wire('V1', 's:pos', 'N1', 't:d'), wire('N1', 's:g', 'P1', 't:g'), wire('N1', 's:s', 'P1', 't:s'), wire('P1', 's:d', 'V1', 't:neg')]} />);
  settle();
  expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(/^Nothing drives the two gates\. Connect an Input to them to get a curve\.$/);
});
