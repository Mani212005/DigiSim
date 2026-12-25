/**
 * @file PartsTray.test.tsx
 * @description The tray offers every part to click or drag, and keeps the user's own chips.
 */

import React, { useRef, useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { CommandBar } from './CommandBar';
import type { ShellActions } from './shellActions';
import { useLibraryElements } from '../../hooks/useLibraryElements';
import { findElement, readLibrary, saveElements } from '../../logic/library/personalLibrary';
import type { CustomComponentDefinition } from '../../types';

const element = (id: string, name: string): CustomComponentDefinition => ({
  id,
  name,
  category: 'User Library',
  pins: [],
  subcircuit: { nodes: [], edges: [] },
  createdAt: '',
  updatedAt: '',
});

/** The bar on its own. Every action it is not given does nothing. */
function Bar(given: Partial<ShellActions>): React.ReactElement {
  const field = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState('');
  const known: Partial<ShellActions> = { boardParts: [], placed: [], process: '180nm', combine: undefined, elements: useLibraryElements(), report: setProblem, ...given };
  const actions = new Proxy(known as ShellActions, { get: (target, key: keyof ShellActions) => (key in target ? target[key] : () => {}) });
  return (
    <>
      <CommandBar actions={actions} field={field} />
      <p role="alert">{problem}</p>
    </>
  );
}

const bar = (): HTMLElement => screen.getByRole('combobox', { name: 'Add a part or run a command' });
const open = (): void => bar().focus();
const show = (given: Partial<ShellActions> = {}): void => {
  render(<Bar {...given} />);
  act(open);
};

const importFile = (text: string): void => {
  const file = new File([text], 'mine.json', { type: 'application/json' });
  file.text = () => Promise.resolve(text);
  fireEvent.change(screen.getByLabelText('File with chips'), { target: { files: [file] } });
};

beforeEach(() => localStorage.clear());

describe('the parts', () => {
  test('all lie ready under their headings, without ready-made gates', () => {
    show();
    for (const name of ['VDD', 'Ground', 'Voltage source', 'NMOS transistor', 'PNP transistor', 'Input', 'Resistor', 'Potentiometer', 'Ready-made cell']) {
      expect(screen.getByRole('option', { name: `Add ${name}` })).toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { name: 'Transistors' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /gate/i })).not.toBeInTheDocument();
  });

  test('are explained while pointed at, and a click places one and closes the tray', () => {
    const addPart = jest.fn();
    show({ addPart });
    expect(screen.getByText('Drag a part onto the canvas, or click to place it.')).toBeInTheDocument();
    const nmos = screen.getByRole('option', { name: 'Add NMOS transistor' });
    fireEvent.mouseMove(nmos);
    expect(screen.getByText('A switch opened by its gate. Gate at 1 joins drain and source.')).toBeInTheDocument();
    fireEvent.click(nmos);
    expect(addPart).toHaveBeenCalledWith('nmos', 'NMOS', { techNode: '180nm' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  test('can be dragged: the canvas is told which part, and the tray makes room', () => {
    jest.useFakeTimers();
    show();
    const dataTransfer = { setData: jest.fn(), setDragImage: jest.fn(), effectAllowed: '' };
    const resistor = screen.getByRole('option', { name: 'Add Resistor' });
    fireEvent.dragStart(resistor, { dataTransfer });
    expect(dataTransfer.setData).toHaveBeenCalledWith('application/digisim', JSON.stringify({ kind: 'palette', type: 'resistor', label: 'Resistor' }));
    act(() => void jest.runAllTimers());
    // Still on the page, as the browser would stop the drag without it.
    expect(resistor).toBeInTheDocument();
    fireEvent.dragEnd(resistor);
    expect(resistor).not.toBeInTheDocument();
    jest.useRealTimers();
  });

  test('Enter takes the best fit, and nothing before something was chosen', () => {
    const addPart = jest.fn();
    show({ addPart });
    fireEvent.keyDown(bar(), { key: 'Enter' });
    expect(addPart).not.toHaveBeenCalled();
    fireEvent.change(bar(), { target: { value: 'res' } });
    fireEvent.keyDown(bar(), { key: 'Enter' });
    expect(addPart).toHaveBeenCalledWith('resistor', 'Resistor', undefined);
  });

  test('Enter runs a command when that fits best, though parts are shown first', () => {
    const [exportSpice, addPart] = [jest.fn(), jest.fn()];
    show({ exportSpice, addPart });
    fireEvent.change(bar(), { target: { value: 'export spice' } });
    fireEvent.keyDown(bar(), { key: 'Enter' });
    expect(exportSpice).toHaveBeenCalled();
    expect(addPart).not.toHaveBeenCalled();
  });
});

test('all commands are one click away', () => {
  show();
  expect(screen.queryByRole('option', { name: 'Export Gerber' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'All commands' }));
  expect(screen.getByRole('option', { name: 'Export Gerber' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'Add NMOS transistor' })).not.toBeInTheDocument();
});

test('Escape and a click elsewhere close the tray', () => {
  show();
  fireEvent.keyDown(bar(), { key: 'Escape' });
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  act(open);
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  act(() => bar().blur());
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('the Parts button of a phone opens the tray without the keyboard', () => {
  render(<Bar />);
  fireEvent.click(screen.getByRole('button', { name: 'Parts' }));
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  expect(bar()).not.toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Parts' }));
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

describe('My chips', () => {
  test('without any, it says how to make one', () => {
    show();
    expect(screen.getByText(/combine them to make a chip of your own/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
  });

  test('a saved one appears at once and can be placed', () => {
    const addPart = jest.fn();
    show({ addPart });
    act(() => void saveElements([element('mux', 'My MUX')]));
    const place = screen.getByRole('option', { name: 'Add My MUX' });
    expect(within(place).getByText('My MUX', { selector: 'span' })).toBeInTheDocument();
    fireEvent.click(place);
    expect(addPart).toHaveBeenCalledWith('customComponent', 'My MUX', { subcircuitRef: 'mux' });
  });

  test('imports a library file, and refuses anything else without losing elements', async () => {
    saveElements([element('mux', 'My MUX')]);
    show();
    importFile(JSON.stringify([element('add', 'Adder')]));
    expect(await screen.findByRole('option', { name: 'Add Adder' })).toBeInTheDocument();
    importFile('{"nodes": []}');
    expect(await screen.findByText('mine.json is not a DigiSim library.')).toBeInTheDocument();
    expect(readLibrary()).toHaveLength(2);
  });

  test('renames one and reorders its pins', () => {
    const pin = (id: string, side: 'LEFT' | 'RIGHT'): CustomComponentDefinition['pins'][number] => ({ id, label: id, type: 'INPUT', side });
    saveElements([{ ...element('mux', 'My MUX'), pins: [pin('A', 'LEFT'), pin('B', 'LEFT')] }]);
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Edit My MUX' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Selector' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move B up' }));
    fireEvent.change(screen.getByLabelText('Name of pin 2'), { target: { value: 'B' } });
    expect(screen.getByText('Two pins are called B.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Name of pin 2'), { target: { value: 'C' } });
    fireEvent.change(screen.getByLabelText('Side of C'), { target: { value: 'TOP' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const [changed] = readLibrary();
    expect(changed.name).toBe('Selector');
    expect(changed.pins.map(({ id, label, side }) => [id, label, side])).toEqual([['B', 'B', 'LEFT'], ['A', 'C', 'TOP']]);
  });

  test('a deleted one leaves the tray, but circuits still find it', () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    saveElements([element('mux', 'My MUX')]);
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Delete My MUX' }));
    expect(screen.queryByRole('option', { name: 'Add My MUX' })).not.toBeInTheDocument();
    expect(findElement('mux')?.name).toBe('My MUX');
  });
});
