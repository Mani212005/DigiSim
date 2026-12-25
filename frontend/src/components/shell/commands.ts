/**
 * @file commands.ts
 * @description The list behind the command bar: every part and every action, and the search in it.
 */

import { ELEMENT } from '../../logic/library/elements';
import type { TechNode } from '../../types';
import type { ShellActions } from './shellActions';

export interface Command {
  id: string;
  title: string;
  group: 'Parts' | 'Simulation' | 'File' | 'View' | 'Canvas' | 'Transistor process' | 'Help';
  description?: string;
  shortcut?: string;
  /** Other words people may type for it. */
  keywords?: string;
  run: () => void;
}

/** Type, name, what it is, and other words for it. */
const PARTS: [type: string, title: string, description: string, keywords: string][] = [
  ['input', 'Input', 'A switch that gives 0 or 1', 'switch logic digital bit toggle source'],
  ['output', 'Output', 'A lamp that shows 0 or 1', 'lamp probe led logic digital state'],
  ['nmos', 'NMOS transistor', 'Conducts when its gate is high', 'nmos fet mosfet switch silicon'],
  ['pmos', 'PMOS transistor', 'Conducts when its gate is low', 'pmos fet mosfet pullup silicon'],
  ['vdd', 'VDD', 'Supply with one pin, 5 V to ground', 'vcc power rail supply'],
  ['ground', 'Ground', 'The 0 V of the circuit', 'gnd 0v vss reference earth zero'],
  ['vsource', 'Voltage source', 'DC source, 5 V', 'dc battery supply power 5v'],
  ['clockSource', 'Clock', 'Square wave, 10 MHz', 'clk pulse oscillator generator frequency'],
  ['resistor', 'Resistor', '220 Ω', 'r ohm passive load divider'],
  ['capacitor', 'Capacitor', '10 pF', 'cap c farad filter passive'],
  ['inductor', 'Inductor', '100 nH', 'coil l henry choke rf passive'],
  ['potentiometer', 'Potentiometer', '10 kΩ, adjustable', 'pot variable resistor wiper 10k'],
  ['led', 'LED', 'Lights up when current flows', 'diode light indicator'],
  ['analogSwitch', 'Switch', 'Opens and closes a wire', 'spst toggle contact button'],
  ['bjtNpn', 'NPN transistor', 'Bipolar transistor', 'bjt npn bipolar mirror'],
  ['bjtPnp', 'PNP transistor', 'Bipolar transistor', 'bjt pnp bipolar mirror'],
  ['subckt', 'Ready-made cell', 'A block with a circuit inside', 'sub-circuit block subckt hierarchy module'],
];

/** Names given to a new part on the canvas, where they are shorter than the title. */
const PART_LABELS: Record<string, string> = {
  nmos: 'NMOS',
  pmos: 'PMOS',
  bjtNpn: 'NPN BJT',
  bjtPnp: 'PNP BJT',
  vsource: 'Voltage Source',
  subckt: 'Sub-Circuit Block',
};

/** Processes a transistor can be made in, with their usual supply. */
const PROCESSES: [TechNode, string][] = [
  ['350nm', '3.3 V'],
  ['180nm', '1.8 V'],
  ['90nm', '1.2 V'],
  ['45nm', '1.0 V'],
  ['28nm', '0.9 V'],
];

/** "Cmd" on Apple devices, otherwise "Ctrl". */
export const COMMAND_KEY = /Mac|iPod|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl';

/** Build the list. What cannot be done right now is left out. */
export function listCommands(actions: ShellActions): Command[] {
  const { addPart, process, setProcess } = actions;
  const silicon = new Set(['nmos', 'pmos']);
  const command = (
    group: Command['group'],
    title: string,
    run: (() => void) | undefined,
    keywords: string,
    more: Pick<Command, 'description' | 'shortcut'> = {}
  ): Command[] => (run ? [{ id: `${group}-${title}`, group, title, run, keywords, ...more }] : []);

  return [
    ...PARTS.map(([type, title, description, keywords]): Command => ({
      id: `part-${type}`,
      group: 'Parts',
      title,
      description,
      keywords,
      run: () => addPart(type, PART_LABELS[type] ?? title, silicon.has(type) ? { techNode: process } : undefined),
    })),
    ...actions.elements.map(({ id, name }): Command => ({
      id: `element-${id}`,
      group: 'Parts',
      title: name,
      description: 'From your library',
      keywords: 'my library element own',
      run: () => addPart(ELEMENT, name, { subcircuitRef: id }),
    })),
    ...actions.boardParts.map((part): Command => ({
      id: `board-${part.id}`,
      group: 'Parts',
      title: part.canonical_name,
      description: `Board part with ${part.pin_map.pins.length} pins`,
      keywords: `hardware ic ${part.aliases.join(' ')} ${part.category ?? ''}`,
      run: () => actions.addBoardPart(part),
    })),

    ...command('Simulation', actions.isRunning ? 'Pause' : 'Run', actions.toggleRun, 'run pause start stop play simulation', { shortcut: 'Space' }),
    ...command('Simulation', 'Step', actions.step, 'next tick clock advance simulation', { description: 'Stop at the next change' }),
    ...command('Simulation', 'Reset', actions.restart, 'restart clear initial state simulation', { description: 'Start again from the beginning' }),

    ...command('File', 'Projects', actions.openProjects, 'open save new folder manager project'),
    ...command('File', 'Project inventory', actions.openInventory, 'stock parts list bom'),
    ...command('File', 'Close project', actions.closeProject, 'leave'),
    ...command('File', 'Examples', actions.openExamples, 'gallery showcase sample ready circuit'),
    ...command('File', 'Import netlist', actions.importNetlist, 'open load json file upload'),
    ...command('File', 'Export JSON', actions.exportJson, 'netlist download save file'),
    ...command('File', 'Export SPICE', actions.exportSpice, 'netlist cir ngspice download file'),
    ...command('File', 'Export Spectre', actions.exportSpectre, 'netlist scs cadence download file'),
    ...command('File', 'Export Gerber', actions.exportGerber, 'pcb gbr board manufacture download file'),

    ...command('View', 'Netlist', actions.toggleNetlist, 'show hide list connections spice json'),
    ...command('View', 'Terminal and truth table', actions.toggleTerminal, 'show hide console truth table', { shortcut: `${COMMAND_KEY} J` }),
    ...command('View', 'DigiCopilot', actions.toggleAssistant, 'ai assistant copilot arrange generate', { description: 'Build or arrange a circuit from words' }),
    ...command('View', '3D board', actions.toggleBoardView, 'pcb view layout'),
    ...command('View', actions.theme === 'dark' ? 'Light colours' : 'Dark colours', actions.toggleTheme, 'theme light dark mode night'),
    ...command('View', 'Fit to screen', actions.fitView, 'zoom center view all'),

    ...command('Canvas', 'Undo', actions.undo, 'back', { shortcut: `${COMMAND_KEY} Z` }),
    ...command('Canvas', 'Redo', actions.redo, 'again', { shortcut: `${COMMAND_KEY} Shift Z` }),
    ...command('Canvas', 'Wire mode', actions.toggleWireMode, 'connect draw line', { shortcut: 'W' }),
    ...command('Canvas', 'Probe mode', actions.toggleProbeMode, 'measure voltage current meter', { shortcut: 'P' }),
    ...command('Canvas', 'Open the selected cell', actions.openSelected, 'drill down inside enter'),
    ...command('Canvas', 'Go back out', actions.leaveElement, 'leave exit parent up main circuit', { shortcut: 'Esc' }),
    ...command('Canvas', 'Clear canvas', actions.clearCanvas, 'delete all empty new blank'),

    ...PROCESSES.map(([name, supply]): Command => ({
      id: `process-${name}`,
      group: 'Transistor process',
      title: `${name} process`,
      description: `${supply} supply${name === process ? ', in use now' : ''}`,
      keywords: 'pdk cmos technology node bsim switch',
      run: () => setProcess(name),
    })),

    ...command('Help', '60-second guide', actions.openGuide, 'tour tutorial learn start interactive'),
    ...command('Help', 'Keyboard shortcuts', actions.openShortcuts, 'hotkeys keys cheatsheet', { shortcut: '?' }),
  ];
}

/**
 * How well a text fits what was typed. The start of a word counts most, then a piece from the middle,
 * then letters that follow each other closely from the start of a word, as in "sw18" for "switch 180".
 * @returns 0 when it does not fit, otherwise higher for a better fit
 */
export function matchScore(typed: string, text: string): number {
  const query = typed.trim().toLowerCase();
  const target = text.toLowerCase();
  if (!query) return 1;
  if (target === query) return 1000;
  const share = query.length / target.length;
  if (target.startsWith(query)) return 500 + share * 100;
  if (target.includes(` ${query}`)) return 400 + share * 50;
  // One or two letters are inside almost any word.
  if (query.length < 3) return 0;
  if (target.includes(query)) return 300 + share * 50;

  const starts = Array.from(target, (_, at) => at).filter((at) => target[at] === query[0] && (at === 0 || target[at - 1] === ' '));
  const spans = starts.map((start) => {
    let at = start;
    for (const letter of query.slice(1)) {
      at = target.indexOf(letter, at + 1);
      if (at < 0) return Infinity;
    }
    return at - start + 1;
  });
  const closeness = query.length / Math.min(Infinity, ...spans);
  return closeness >= 0.5 ? closeness * 50 : 0;
}

/** Adding a part is the most common wish, so a part wins from an action that fits about as well. */
const PARTS_FIRST = 150;

/** Commands that fit what was typed, best first. Everything, in its own order, when nothing was typed. */
export function findCommands(commands: Command[], typed: string): Command[] {
  if (!typed.trim()) return commands;
  const query = typed.trim().toLowerCase();
  const score = ({ title, description = '', keywords = '', group }: Command): number => {
    const fit =
      Math.max(matchScore(query, title) * 3, ...keywords.split(' ').map((word) => matchScore(query, word) * 1.2)) +
      (query.length > 2 && description.toLowerCase().includes(query) ? 100 : 0) +
      (group.toLowerCase().startsWith(query) ? 100 : 0);
    return fit > 0 && group === 'Parts' ? fit + PARTS_FIRST : fit;
  };
  return commands
    .map((command) => ({ command, fit: score(command) }))
    .filter(({ fit }) => fit > 0)
    .sort((a, b) => b.fit - a.fit)
    .map(({ command }) => command);
}
