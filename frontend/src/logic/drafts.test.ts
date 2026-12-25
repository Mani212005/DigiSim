/**
 * @file drafts.test.ts
 * @description Tests the kept circuits of tabs that share one browser. Each `openDrafts` is a tab.
 */

import type { DigiNode, ProjectState } from '../types';
import { openDrafts } from './drafts';

const circuit = (...labels: string[]): ProjectState => ({
  nodes: labels.map((label): DigiNode => ({ id: label, type: 'input', position: { x: 0, y: 0 }, data: { label, value: 0 } })),
  edges: [],
});
const labels = (state: ProjectState | null | undefined): string[] | undefined => state?.nodes.map(({ data }) => data.label);
const newest = (): string[] | undefined => labels(openDrafts().read());
/** A tab that shows what is kept. */
const openTab = () => {
  const tab = openDrafts();
  tab.read();
  return tab;
};

beforeEach(() => localStorage.clear());
afterEach(() => jest.restoreAllMocks());

test('one tab goes on from its own work', () => {
  const tab = openTab();
  tab.save(circuit('a'));
  tab.save(circuit('a', 'b'));
  expect(newest()).toEqual(['a', 'b']);
  expect(tab.others()).toEqual([]);
});

test('a tab without changes writes nothing over newer work', () => {
  openTab().save(circuit('a'));
  const [old, busy] = [openTab(), openTab()];
  busy.save(circuit('a', 'b'));
  old.save(circuit('a'));
  expect(newest()).toEqual(['a', 'b']);
  expect(old.others()).toEqual([]);
});

test('two tabs that take turns keep one circuit each, however often', () => {
  openTab().save(circuit('a'));
  const [one, two] = [openTab(), openTab()];
  one.save(circuit('a', 'one'));
  two.save(circuit('a', 'two'));
  one.save(circuit('a', 'one', 'more'));
  two.save(circuit('a', 'two', 'more'));
  expect(newest()).toEqual(['a', 'two', 'more']);
  expect(two.others().map(labels)).toEqual([['a', 'one', 'more']]);
});

test('three tabs lose nothing', () => {
  openTab().save(circuit('a'));
  const tabs = [openTab(), openTab(), openTab()];
  tabs.forEach((tab, nth) => tab.save(circuit('a', `tab ${nth}`)));
  expect(newest()).toEqual(['a', 'tab 2']);
  expect(tabs[0].others().map(labels)).toEqual([['a', 'tab 0'], ['a', 'tab 1']]);
});

test('the same change in two tabs is one circuit', () => {
  openTab().save(circuit('a'));
  const [one, two] = [openTab(), openTab()];
  one.save(circuit('a', 'b'));
  two.save(circuit('a', 'b'));
  expect(two.others()).toEqual([]);
});

test('a circuit put into a project leaves, but not the newer one of another tab', () => {
  const one = openTab();
  one.save(circuit('a'));
  const two = openTab();
  two.save(circuit('a', 'b'));
  one.discard();
  expect(newest()).toEqual(['a', 'b']);
  two.discard();
  expect(newest()).toBeUndefined();
});

test('a browser without room is told apart, and nothing is lost by trying', () => {
  openTab().save(circuit('a'));
  const [one, two] = [openTab(), openTab()];
  one.save(circuit('a', 'one'));
  const full = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError');
  });
  expect(two.save(circuit('a', 'two'))).toBe(false);
  expect(newest()).toEqual(['a', 'one']);
  full.mockRestore();
  expect(two.save(circuit('a', 'two'))).toBe(true);
  expect(two.others().map(labels)).toEqual([['a', 'one']]);
});
