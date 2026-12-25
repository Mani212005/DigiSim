/**
 * @file ComponentLibraryPanel.test.tsx
 * @description Verifies how the toolbox shows, fills and imports My Library.
 */

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ComponentLibraryPanel } from './ComponentLibraryPanel';
import { readLibrary, saveElements } from '../logic/library/personalLibrary';
import type { CustomComponentDefinition } from '../types';

const element = (id: string, name: string): CustomComponentDefinition => ({
  id,
  name,
  category: 'User Library',
  pins: [],
  subcircuit: { nodes: [], edges: [] },
  createdAt: '',
  updatedAt: '',
});

const show = (addNode = jest.fn()): jest.Mock => {
  render(<ComponentLibraryPanel onPaletteDragStart={() => {}} addNode={addNode} />);
  return addNode;
};

const importFile = (text: string): void => {
  const file = new File([text], 'mine.json', { type: 'application/json' });
  file.text = () => Promise.resolve(text);
  fireEvent.change(screen.getByLabelText('Import'), { target: { files: [file] } });
};

describe('ComponentLibraryPanel', () => {
  beforeEach(() => localStorage.clear());

  test('an empty library says how to make the first element', () => {
    show();
    expect(screen.getByText('No elements yet')).toBeInTheDocument();
    expect(screen.getByText(/press combine/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
  });

  test('a saved element appears at once and can be placed', () => {
    const addNode = show();
    act(() => void saveElements([element('mux', 'My MUX')]));
    fireEvent.click(screen.getByRole('button', { name: 'Add My MUX' }));
    expect(addNode).toHaveBeenCalledWith('customComponent', 'My MUX', 'mux');
    fireEvent.change(screen.getByLabelText('Search my elements'), { target: { value: 'adder' } });
    expect(screen.getByText(/nothing in my library is called/i)).toBeInTheDocument();
  });

  test('imports a library file, and refuses anything else without losing elements', async () => {
    saveElements([element('mux', 'My MUX')]);
    show();
    importFile(JSON.stringify([element('add', 'Adder')]));
    expect(await screen.findByRole('button', { name: 'Add Adder' })).toBeInTheDocument();
    importFile('{"nodes": []}');
    expect(await screen.findByRole('alert')).toHaveTextContent('mine.json is not a DigiSim library.');
    expect(readLibrary()).toHaveLength(2);
  });
});
