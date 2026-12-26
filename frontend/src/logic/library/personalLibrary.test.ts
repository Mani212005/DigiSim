/**
 * @file personalLibrary.test.ts
 * @description The library holds what the user made and nothing else: older versions' ready-made
 * gates leave it, while everything that uses them keeps working.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode } from '../../types';
import { runSimulation } from '../simulation';
import { findElement, readLibrary, removeShippedCells, saveElements, subscribeToLibrary } from './personalLibrary';
import { STANDARD_CELL_DEFS } from './standardCells';

const KEY = 'customComponents';
const OLD_SEED_KEY = 'digisim_std_cells_version';

const node = (id: string, type: string, data: Partial<DigiNode['data']> = {}): DigiNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, ...data },
});
const wire = (source: string, sourceHandle: string | null, target: string, targetHandle: string | null): DigiEdge => ({
  id: `${source}-${target}`,
  source,
  sourceHandle,
  target,
  targetHandle,
});

/** Made by a user, out of a ready-made gate. */
const buffer: CustomComponentDefinition = {
  id: 'custom_1',
  name: 'My buffer',
  category: 'User Library',
  pins: [
    { id: 'i', label: 'IN', type: 'INPUT', side: 'LEFT' },
    { id: 'o', label: 'OUT', type: 'OUTPUT', side: 'RIGHT' },
  ],
  subcircuit: {
    nodes: [
      node('i', 'input'),
      node('n1', 'customComponent', { subcircuitRef: 'std-not' }),
      node('n2', 'customComponent', { subcircuitRef: 'std-not' }),
      node('o', 'output'),
    ],
    edges: [wire('i', null, 'n1', 't:in'), wire('n1', 's:out', 'n2', 't:in'), wire('n2', 's:out', 'o', null)],
  },
  createdAt: '2026-05-01T00:00:00.000Z',
  updatedAt: '2026-05-01T00:00:00.000Z',
};

/** A browser as an older version left it. */
const oldBrowser = (elements: CustomComponentDefinition[]): void => {
  localStorage.setItem(KEY, JSON.stringify(elements));
  localStorage.setItem(OLD_SEED_KEY, '1');
};
const names = (): string[] => readLibrary().map(({ name }) => name);

describe('personal library', () => {
  beforeEach(() => localStorage.clear());

  test('starts empty', () => {
    removeShippedCells();
    expect(readLibrary()).toEqual([]);
  });

  test('ready-made gates are taken out, and what the user made stays', () => {
    oldBrowser([...STANDARD_CELL_DEFS, buffer]);
    removeShippedCells();
    expect(names()).toEqual(['My buffer']);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([buffer]);
    expect(localStorage.getItem(OLD_SEED_KEY)).toBeNull();
  });

  test('a ready-made gate that was changed belongs to the user', () => {
    const [not] = STANDARD_CELL_DEFS;
    oldBrowser([{ ...not, name: 'My NOT' }]);
    removeShippedCells();
    expect(names()).toEqual(['My NOT']);
    expect(findElement('std-not')!.name).toBe('My NOT');
  });

  test('importing an old library file does not bring the gates back', () => {
    saveElements([...STANDARD_CELL_DEFS, buffer]);
    expect(names()).toEqual(['My buffer']);
  });

  test.each([0, 1])('an element built from a ready-made gate still computes %i', (value) => {
    oldBrowser([...STANDARD_CELL_DEFS, buffer]);
    removeShippedCells();
    const nodes = [node('a', 'input', { value }), node('u', 'customComponent', { subcircuitRef: 'custom_1' }), node('y', 'output')];
    const result = runSimulation(nodes, [wire('a', null, 'u', 't:i'), wire('u', 's:o', 'y', null)]);
    expect(result.find(({ id }) => id === 'y')!.data.value).toBe(value);
  });

  test('saving replaces by id and tells listeners', () => {
    const listener = jest.fn();
    const stop = subscribeToLibrary(listener);
    saveElements([buffer]);
    saveElements([{ ...buffer, name: 'Renamed' }]);
    stop();
    saveElements([buffer]);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(names()).toEqual(['My buffer']);
  });

  test('damaged storage reads as empty', () => {
    localStorage.setItem(KEY, '{oops');
    expect(readLibrary()).toEqual([]);
  });
});
