/**
 * @file App.test.tsx
 * @description Smoke tests for the DigiSim root App component — verifies the header,
 * the command bar, and the windows they open.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';

afterEach(() => localStorage.clear());

test('shows the name, the file, the run button and the command bar', () => {
  render(<App />);
  expect(screen.getByText('DigiSim')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'File: Draft' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Running' })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Add a part or run a command' })).toBeInTheDocument();
});

test('pausing offers a step and a reset', () => {
  render(<App />);
  expect(screen.queryByRole('button', { name: 'Step' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Running' }));
  expect(screen.getByRole('button', { name: 'Paused' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Step' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
});

test('adds a part from the command bar', () => {
  render(<App />);
  const bar = screen.getByRole('combobox', { name: 'Add a part or run a command' });
  fireEvent.focus(bar);
  fireEvent.change(bar, { target: { value: 'nmos' } });
  fireEvent.keyDown(bar, { key: 'Enter' });
  expect(screen.getByText('7 parts')).toBeInTheDocument();
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('dark colours stay after a reload', () => {
  const { unmount } = render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Dark colours' }));
  expect(document.documentElement.dataset.theme).toBe('dark');
  unmount();
  render(<App />);
  expect(document.documentElement.dataset.theme).toBe('dark');
  fireEvent.click(screen.getByRole('button', { name: 'Light colours' }));
  expect(document.documentElement.dataset.theme).toBe('light');
});

test('Combine parts is offered once several are selected', () => {
  render(<App />);
  const offers = (): boolean => {
    fireEvent.focus(screen.getByRole('combobox'));
    const isThere = screen.queryByRole('option', { name: 'Combine parts' }) !== null;
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    return isThere;
  };
  expect(offers()).toBe(false);
  fireEvent.keyDown(window, { key: 'a', metaKey: true });
  expect(offers()).toBe(true);
});

test('Examples in the file menu opens the examples', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /^file/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Examples' }));
  expect(screen.getByRole('heading', { level: 2, name: 'Examples' })).toBeInTheDocument();
  expect(screen.getByText('CMOS inverter')).toBeInTheDocument();
});

test('a new visitor gets a short start, and an example to try', () => {
  const { unmount } = render(<App />);
  const card = screen.getByRole('region', { name: 'How it works' });
  expect(card).toBeInTheDocument();
  expect(screen.getByText('6 parts')).toBeInTheDocument();
  expect(screen.getByText('No problems')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show an example' }));
  expect(card).not.toBeInTheDocument();
  expect(screen.getByText('7 parts')).toBeInTheDocument();
  unmount();

  render(<App />);
  expect(screen.queryByRole('region', { name: 'How it works' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Help' }));
  fireEvent.click(screen.getByRole('button', { name: 'How it works' }));
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
  expect(screen.queryByRole('region', { name: 'How it works' })).not.toBeInTheDocument();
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
    expect(screen.getByText('2 parts')).toBeInTheDocument();
    fireEvent.focus(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: 'Add NMOS transistor' }));
    expect(screen.getByText('3 parts')).toBeInTheDocument();
    await waitFor(() => {
      const { nodes } = JSON.parse(localStorage.getItem('digisim.draft') ?? '{}');
      expect(new Set(nodes.map(({ id }: { id: string }) => id)).size).toBe(3);
    });
  });

  test('starts normally when the kept copy is damaged', () => {
    localStorage.setItem('digisim.draft', '{"nodes": 1');
    render(<App />);
    expect(screen.getByText('6 parts')).toBeInTheDocument();
  });
});
