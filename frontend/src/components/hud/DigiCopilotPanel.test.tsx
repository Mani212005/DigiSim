/**
 * @file DigiCopilotPanel.test.tsx
 * @description Checks that the copilot builds real circuits, refuses what it does not know and predicts nothing.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import DigiCopilotPanel from './DigiCopilotPanel';
import { simulate } from '../../logic/simulation';
import type { DigiEdge, DigiNode } from '../../types';

/** Ask the copilot for a circuit and return what it put on the canvas, if anything. */
function synthesize(prompt: string): { nodes: DigiNode[]; edges: DigiEdge[] } | undefined {
  let result: { nodes: DigiNode[]; edges: DigiEdge[] } | undefined;
  render(
    <DigiCopilotPanel
      open
      nodes={[]}
      onClose={jest.fn()}
      onApplySchematic={(nodes, edges) => { result = { nodes, edges }; return true; }}
    />
  );
  fireEvent.change(screen.getByRole('textbox'), { target: { value: prompt } });
  fireEvent.click(screen.getByRole('button', { name: 'Synthesize' }));
  return result;
}

test('the inverter is made of transistors and inverts', () => {
  const { nodes, edges } = synthesize('CMOS Inverter')!;
  expect(nodes.map(({ type }) => type)).toEqual(expect.arrayContaining(['pmos', 'nmos']));
  for (const value of [0, 1]) {
    const driven = nodes.map((n) => (n.type === 'input' ? { ...n, data: { ...n.data, value } } : n));
    expect(simulate(driven, edges).find(({ type }) => type === 'output')!.data.value).toBe(1 - value);
  }
});

test('the divider halves its supply', () => {
  const { nodes, edges } = synthesize('voltage divider')!;
  const lower = simulate(nodes, edges).find(({ data }) => data.label.startsWith('R2'))!;
  expect(lower.data.voltageDrop).toBeCloseTo(2.5, 4);
});

test('an unknown request changes nothing and says what is supported', () => {
  expect(synthesize('5-stage pipelined CPU')).toBeUndefined();
  expect(screen.getByText(/not supported/i)).toBeInTheDocument();
});

test('sizing is labelled as a rule of thumb and predicts no delay or gain', () => {
  render(<DigiCopilotPanel open nodes={[]} onClose={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /w\/l/i }));
  fireEvent.click(screen.getByRole('button', { name: /suggest/i }));
  expect(screen.getByText(/1800 nm/)).toBeInTheDocument();
  expect(screen.getAllByText(/rule of thumb/i).length).toBeGreaterThan(0);
  expect(screen.queryByText(/predicted|delay|gain/i)).not.toBeInTheDocument();
});

test('offers no corner simulation, because there is none', () => {
  render(<DigiCopilotPanel open nodes={[]} onClose={jest.fn()} />);
  expect(screen.queryByText(/PVT/)).not.toBeInTheDocument();
});
