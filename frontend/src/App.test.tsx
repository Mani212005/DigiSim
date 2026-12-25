/**
 * @file App.test.tsx
 * @description Smoke tests for the DigiSim root App component — verifies the EDA navbar,
 * transport controls, silicon component palette sections, and modal triggers.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';

test('renders the DigiSim brand and v2.0 Pro tag', () => {
  render(<App />);
  expect(screen.getByText('DigiSim')).toBeInTheDocument();
  expect(screen.getByText(/v2\.0 pro/i)).toBeInTheDocument();
});

test('renders professional EDA menu bar and transport controls', () => {
  render(<App />);
  expect(screen.getByRole('button', { name: /file/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /simulate/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /tools/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /help/i })).toBeInTheDocument();
  expect(screen.getByTitle(/run \/ pause simulation/i)).toBeInTheDocument();
});

test('says photo to circuit is not ready and offers no way to start it', () => {
  render(<App />);
  expect(screen.getByRole('button', { name: /photo to circuit.*not ready yet/i })).toBeDisabled();
  expect(screen.queryByText(/camera|upload/i)).not.toBeInTheDocument();
});

test('opening Silicon Primitives shows transistor categories and allows navigation back', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  expect(screen.getByText(/cmos transistors \(bsim\)/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /add nmos transistor/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /add pmos transistor/i })).toBeInTheDocument();

  // Back returns to the menu.
  fireEvent.click(screen.getByRole('button', { name: /back to toolbox menu/i }));
  expect(screen.getByRole('button', { name: /silicon primitives/i })).toBeInTheDocument();
});

test('transistor-first: Digital I/O tab offers no ready-made gate primitives', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  fireEvent.click(screen.getByRole('button', { name: /digital i\/o/i }));

  for (const gate of ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR']) {
    expect(
      screen.queryByRole('button', { name: new RegExp(`add ${gate} gate`, 'i') })
    ).not.toBeInTheDocument();
  }
  // Nor does the library: what is in there, the user made.
  fireEvent.click(screen.getByRole('button', { name: /my library/i }));
  expect(screen.getByText('No elements yet')).toBeInTheDocument();
});

test('renders Input and Output palette chips in Digital I/O tab', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  fireEvent.click(screen.getByRole('button', { name: /digital i\/o/i }));
  expect(screen.getByRole('button', { name: /add input/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /add output/i })).toBeInTheDocument();
});

test('renders passives and power references when switching to Passives & Ref tab', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
  fireEvent.click(screen.getByRole('button', { name: /passives & ref/i }));
  expect(screen.getByRole('button', { name: /add voltage source/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /add ground/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /add resistor/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /add capacitor/i })).toBeInTheDocument();
});

test('renders the Clear Canvas button in toolbox', () => {
  render(<App />);
  expect(screen.getByRole('button', { name: /clear canvas/i })).toBeInTheDocument();
});

test('clicking Examples opens the CircuitGalleryModal', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /examples/i }));
  expect(screen.getByRole('heading', { level: 2, name: /circuit gallery showcase/i })).toBeInTheDocument();
  expect(screen.getByText('180nm CMOS Inverter')).toBeInTheDocument();
});

test('opening Help menu allows launching the 60-Sec Interactive Guide', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /help/i }));
  fireEvent.click(screen.getByRole('button', { name: /60-sec interactive guide/i }));
  expect(screen.getByText(/step 1 of 5/i)).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: /canvas & component palette/i })).toBeInTheDocument();
});

describe('a guest coming back', () => {
  const kept = {
    nodes: [
      { id: '5', type: 'input', position: { x: 0, y: 0 }, data: { label: 'Mine', value: 0 } },
      { id: '41', type: 'output', position: { x: 200, y: 0 }, data: { label: 'Out', value: 0 } },
    ],
    edges: [],
  };
  beforeEach(() => localStorage.setItem('digisim.draft', JSON.stringify(kept)));
  afterEach(() => localStorage.clear());

  test('finds their circuit, and new parts do not replace old ones', async () => {
    render(<App />);
    expect(screen.getByText('2 Nodes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /silicon primitives/i }));
    fireEvent.click(screen.getByRole('button', { name: /add nmos transistor/i }));
    expect(screen.getByText('3 Nodes')).toBeInTheDocument();
    await waitFor(() => {
      const { nodes } = JSON.parse(localStorage.getItem('digisim.draft') ?? '{}');
      expect(new Set(nodes.map(({ id }: { id: string }) => id)).size).toBe(3);
    });
  });

  test('starts normally when the kept copy is damaged', () => {
    localStorage.setItem('digisim.draft', '{"nodes": 1');
    render(<App />);
    expect(screen.getByText('3 Nodes')).toBeInTheDocument();
  });
});
