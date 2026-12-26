/**
 * @file ProblemsSheet.test.tsx
 * @description The list says each problem in plain words, goes to its part, and repairs what it can.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { undrivenReason } from '../../logic/simulation/analogSolve';
import { ProblemsSheet } from './ProblemsSheet';

const part = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({ id, type, position: { x: 0, y: 0 }, data: { label: id, value: 0, ...data } });
const wire: DigiEdge = { id: 'w', source: 'A', target: 'AND', targetHandle: 'a' };

test('names the open input, goes to its part and ties it to ground', () => {
  const [goTo, onFix] = [jest.fn(), jest.fn()];
  render(<ProblemsSheet nodes={[part('A', 'input'), part('AND', 'andGate')]} edges={[wire]} goTo={goTo} onFix={onFix} />);
  fireEvent.click(screen.getByRole('button', { name: 'AND: nothing drives input B' }));
  expect(goTo).toHaveBeenCalledWith('AND');

  fireEvent.click(screen.getByRole('button', { name: 'Fix 1 problem' }));
  const [nodes, edges] = onFix.mock.calls[0];
  expect(nodes.at(-1)).toMatchObject({ type: 'ground' });
  expect(edges.at(-1)).toMatchObject({ target: 'AND', targetHandle: 'b' });
});

test('says an undriven gate in the same words as the card, and offers no repair for it', () => {
  const transistor = part('N1', 'nmos');
  transistor.data.simWarning = `Not simulated: ${undrivenReason(transistor)}`;
  render(<ProblemsSheet nodes={[transistor]} edges={[{ id: 'w', source: 'N1', target: 'N1' }]} goTo={jest.fn()} onFix={jest.fn()} />);
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['N1: nothing drives the gate']);
});

test('a circuit that may only be looked at is not changed', () => {
  render(<ProblemsSheet nodes={[part('A', 'input'), part('AND', 'andGate')]} edges={[wire]} goTo={jest.fn()} />);
  expect(screen.queryByRole('button', { name: /Fix/ })).not.toBeInTheDocument();
});

test('a loose part is one problem, and an LED is never tied to ground', () => {
  render(<ProblemsSheet nodes={[part('Y', 'output'), part('LED1', 'led'), part('LED2', 'led'), part('R1', 'resistor')]} edges={[{ id: 'w', source: 'LED2', sourceHandle: 's:b', target: 'R1', targetHandle: 't:a' }]} goTo={jest.fn()} onFix={jest.fn()} />);
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Y: nothing drives it', 'LED1: not connected', 'LED2: nothing drives it', 'Fix 1 problem']);
});
