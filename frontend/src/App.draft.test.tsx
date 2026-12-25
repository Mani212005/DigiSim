/**
 * @file App.draft.test.tsx
 * @description Tests that a guest never loses a circuit: two tabs share one browser, and each may
 * hold another version.
 */

import { act, render } from '@testing-library/react';
import App from './App';
import type { DigiNode, ProjectState } from './types';

const KEY = 'digisim.draft';
/** A circuit of Inputs, as many as asked for. */
const circuitOf = (count: number): ProjectState => ({
  nodes: Array.from({ length: count }, (_, nth): DigiNode => ({
    id: `${nth + 1}`,
    type: 'input',
    position: { x: 0, y: nth * 80 },
    data: { label: `In ${nth + 1}`, value: 0 },
  })),
  edges: [],
});
const partsKept = (): number => (JSON.parse(localStorage.getItem(KEY) ?? '{"nodes":[]}') as ProjectState).nodes.length;
/** What another tab does when it saves. */
const saveInOtherTab = (count: number): void =>
  localStorage.setItem(KEY, JSON.stringify({ ...circuitOf(count), version: `other tab, ${count} parts` }));
const closeTab = (): void => act(() => void window.dispatchEvent(new Event('pagehide')));
const passTime = (): void => act(() => void jest.advanceTimersByTime(2000));

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  localStorage.setItem('digisim_tour_completed', '1');
  localStorage.setItem(KEY, JSON.stringify(circuitOf(4)));
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  localStorage.clear();
});

test('closing an old tab does not erase newer work from another tab', () => {
  render(<App />);
  passTime();
  saveInOtherTab(8);
  closeTab();
  expect(partsKept()).toBe(8);
});

test('solving a circuit does not change what is kept', () => {
  const [first, second] = circuitOf(2).nodes;
  const inverter: ProjectState = {
    nodes: [first, { ...second, type: 'notGate' }],
    edges: [{ id: 'e', source: first.id, target: second.id, targetHandle: 'a' }],
  };
  const text = JSON.stringify(inverter);
  localStorage.setItem(KEY, text);
  render(<App />);
  passTime();
  closeTab();
  expect(localStorage.getItem(KEY)).toBe(text);
});
