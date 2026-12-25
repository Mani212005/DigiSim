/**
 * @file commands.test.ts
 * @description The command list offers what can be done now, and the search finds it.
 */

import { findCommands, listCommands, matchScore } from './commands';
import type { ShellActions } from './shellActions';

const base = {
  isRunning: true,
  boardParts: [],
  elements: [{ id: 'half', name: 'Half adder' }],
  process: '180nm',
  theme: 'light',
} as Partial<ShellActions>;

/** Every action answers with its own name. */
const actionsWith = (more: Partial<ShellActions> = {}): ShellActions =>
  new Proxy({ ...base, ...more } as ShellActions, {
    get: (target, key: keyof ShellActions) => (key in target ? target[key] : jest.fn()),
  });

const titles = (typed: string, more?: Partial<ShellActions>): string[] =>
  findCommands(listCommands(actionsWith(more)), typed).map(({ title }) => title);

test.each([
  ['nmos', 'NMOS transistor'],
  ['res', 'Resistor'],
  ['gnd', 'Ground'],
  ['spice', 'Export SPICE'],
  ['ai', 'DigiCopilot'],
  ['28nm', '28nm process'],
  ['half', 'Half adder'],
  ['shortcuts', 'Keyboard shortcuts'],
  ['truth table', 'Terminal and truth table'],
])('"%s" finds %s first', (typed, first) => {
  expect(titles(typed)[0]).toBe(first);
});

test('nothing typed lists everything, nonsense lists nothing', () => {
  expect(titles('').length).toBeGreaterThan(40);
  expect(titles('xyz123nonexistent')).toEqual([]);
});

test('what cannot be done now is not offered', () => {
  const nothing = { undo: undefined, redo: undefined, openInventory: undefined, closeProject: undefined, openSelected: undefined, leaveElement: undefined };
  expect(titles('', nothing)).not.toEqual(expect.arrayContaining(['Undo']));
  expect(titles('', nothing)).not.toEqual(expect.arrayContaining(['Close project']));
  expect(titles('')).toEqual(expect.arrayContaining(['Undo', 'Close project']));
});

test('a part starts with the chosen process, and an own element with its definition', () => {
  const addPart = jest.fn();
  const commands = listCommands(actionsWith({ addPart, process: '28nm' }));
  commands.find(({ title }) => title === 'PMOS transistor')!.run();
  expect(addPart).toHaveBeenCalledWith('pmos', 'PMOS', { techNode: '28nm' });
  commands.find(({ title }) => title === 'Half adder')!.run();
  expect(addPart).toHaveBeenLastCalledWith('customComponent', 'Half adder', { subcircuitRef: 'half' });
});

test('scattered letters do not count as a match', () => {
  expect(matchScore('quantum', 'Resistor')).toBe(0);
  expect(matchScore('nt', 'Netlist')).toBeLessThan(matchScore('net', 'Netlist'));
});
