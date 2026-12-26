/**
 * @file commands.ts
 * @description The list behind the command bar: every part and every action, and the search in it.
 */

import { ELEMENT } from '../../logic/library/elements';
import type { CanvasDropPayload, TechNode } from '../../types';
import { PART_GROUPS } from './parts';
import type { ShellActions } from './shellActions';

/** How a part shows in the tray. */
export interface Tile {
  /** Heading it stands under. */
  section: string;
  /** Node type, for the drawing. */
  type: string;
  name: string;
  pins?: { length: number };
  /** Set for a chip the user made: its id in My Library. */
  ownId?: string;
  /** What the canvas gets when it is dropped there. */
  drop: CanvasDropPayload;
}

export interface Command {
  id: string;
  title: string;
  group: 'Parts' | 'In this circuit' | 'Simulation' | 'File' | 'View' | 'Canvas' | 'Transistor process' | 'Help';
  description?: string;
  shortcut?: string;
  /** Other words people may type for it. */
  keywords?: string;
  /** Only for parts to add. */
  tile?: Tile;
  run: () => void;
}

export const MY_CHIPS = 'My chips';

/** The few commands to show under the parts before anything is typed. */
export const USUAL_COMMANDS = ['Show graph', 'Hide graph', 'Show truth table', 'Hide truth table', 'Combine parts', 'Select all', 'Fit to screen', 'Set inputs to 0', 'Examples', 'Clear canvas'];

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
    ...PART_GROUPS.flatMap(({ title: section, parts }) =>
      parts.map(({ type, name, title, label = title, about, keywords }): Command => {
        const data = silicon.has(type) ? { techNode: process } : undefined;
        return {
          id: `part-${type}`,
          group: 'Parts',
          title,
          description: about,
          keywords: `${keywords} ${section}`,
          tile: { section, type, name, drop: { kind: 'palette', type, label, data } },
          run: () => addPart(type, label, data),
        };
      })
    ),
    ...actions.elements.map(({ id, name, pins }): Command => {
      const data = { subcircuitRef: id };
      return {
        id: `element-${id}`,
        group: 'Parts',
        title: name,
        description: `Your own chip, with ${pins.length} ${pins.length === 1 ? 'pin' : 'pins'}.`,
        keywords: 'my library element chip own',
        tile: { section: MY_CHIPS, type: ELEMENT, name, pins, ownId: id, drop: { kind: 'palette', type: ELEMENT, label: name, data } },
        run: () => addPart(ELEMENT, name, data),
      };
    }),
    ...actions.boardParts.map((part): Command => ({
      id: `board-${part.id}`,
      group: 'Parts',
      title: part.canonical_name,
      description: `Board part with ${part.pin_map.pins.length} pins.`,
      keywords: `hardware ic board ${part.aliases.join(' ')} ${part.category ?? ''}`,
      tile: { section: 'Board parts', type: 'hardware', name: part.canonical_name, pins: part.pin_map.pins, drop: { kind: 'library', component: part } },
      run: () => actions.addBoardPart(part),
    })),
    ...actions.placed.map(({ id, name, kind }): Command => ({
      id: `placed-${id}`,
      group: 'In this circuit',
      title: name,
      description: kind,
      run: () => actions.goTo(id),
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

    ...command('View', actions.isGraphOpen ? 'Hide graph' : 'Show graph', actions.toggleGraph, 'graph waveform signals scope oscilloscope wave plot timing voltage time', { description: 'Signals over time', shortcut: 'G' }),
    ...command('View', actions.openSheet === 'table' ? 'Hide truth table' : 'Show truth table', () => actions.toggleSheet('table'), 'truth table cases logic', { description: 'Every case of the inputs', shortcut: 'T' }),
    ...command('View', actions.openSheet === 'problems' ? 'Hide problems' : 'Show problems', () => actions.toggleSheet('problems'), 'problems issues errors warnings check fix', { description: 'What is wrong with the circuit', shortcut: 'P' }),
    ...command('View', 'Netlist', actions.toggleNetlist, 'show hide list connections spice json'),
    ...command('View', 'Terminal', actions.toggleTerminal, 'show hide console json table', { shortcut: `${COMMAND_KEY} J` }),
    ...command('View', 'DigiCopilot', actions.toggleAssistant, 'ai assistant copilot arrange generate', { description: 'Build or arrange a circuit from words' }),
    ...command('View', '3D board', actions.toggleBoardView, 'pcb view layout'),
    ...command('View', actions.theme === 'dark' ? 'Light colours' : 'Dark colours', actions.toggleTheme, 'theme light dark mode night'),
    ...command('View', actions.isReal ? 'Symbols' : 'Real parts', actions.toggleLook, 'look real parts symbols schematic drawing picture', { description: 'How parts look on the canvas' }),
    ...command('View', 'Fit to screen', actions.fitView, 'zoom center view all', { shortcut: '0' }),

    ...command('Canvas', 'Undo', actions.undo, 'back', { shortcut: `${COMMAND_KEY} Z` }),
    ...command('Canvas', 'Redo', actions.redo, 'again', { shortcut: `${COMMAND_KEY} Shift Z` }),
    ...command('Canvas', 'Combine parts', actions.combine, 'chip element package group make own', { shortcut: `${COMMAND_KEY} G` }),
    ...command('Canvas', 'Select all', actions.selectAll, 'everything', { shortcut: `${COMMAND_KEY} A` }),
    ...command('Canvas', 'Set inputs to 0', actions.clearInputs, 'zero low off'),
    ...command('Canvas', 'Select tool', () => actions.setTool('select'), 'pointer move drag box', { shortcut: 'V' }),
    ...command('Canvas', 'Wire tool', () => actions.setTool('wire'), 'connect draw line', { shortcut: 'W' }),
    ...command('Canvas', 'Pan tool', () => actions.setTool('pan'), 'hand move view scroll', { shortcut: 'H' }),
    ...command('Canvas', 'Open the selected cell', actions.openSelected, 'drill down inside enter'),
    ...command('Canvas', 'Go back out', actions.leaveElement, 'leave exit parent up main circuit', { shortcut: 'Esc' }),
    ...command('Canvas', 'Clear canvas', actions.clearCanvas, 'delete all empty new blank'),

    ...PROCESSES.map(([name, supply]): Command => ({
      id: `process-${name}`,
      group: 'Transistor process',
      title: `${name} process`,
      description: `${supply} supply${name === process ? ', in use now' : ''}`,
      keywords: 'pdk cmos technology node bsim',
      run: () => setProcess(name),
    })),

    ...command('Help', 'How it works', actions.openGuide, 'guide tour tutorial learn start'),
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

/** Someone who types "input" wants to add one more often than to find one. */
const PLACED_LAST = 0.1;

/** Commands that fit what was typed, best first. Everything, in its own order, when nothing was typed. */
export function findCommands(commands: Command[], typed: string): Command[] {
  if (!typed.trim()) return commands;
  const query = typed.trim().toLowerCase();
  const score = ({ title, description = '', keywords = '', group }: Command): number => {
    const fit =
      Math.max(matchScore(query, title) * 3, ...keywords.split(' ').map((word) => matchScore(query, word) * 1.2)) +
      (query.length > 2 && description.toLowerCase().includes(query) ? 100 : 0) +
      (group.toLowerCase().startsWith(query) ? 100 : 0);
    if (group === 'In this circuit') return fit * PLACED_LAST;
    return fit > 0 && group === 'Parts' ? fit + PARTS_FIRST : fit;
  };
  return commands
    .map((command) => ({ command, fit: score(command) }))
    .filter(({ fit }) => fit > 0)
    .sort((a, b) => b.fit - a.fit)
    .map(({ command }) => command);
}
