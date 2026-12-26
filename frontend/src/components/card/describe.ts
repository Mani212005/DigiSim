/**
 * @file describe.ts
 * @description Says in a sentence what a part does right now, from what the simulation found. What it
 * did not find is said as well, and never made up.
 */

import { definitionOf } from '../../logic/library/elements';
import { CellRegistry } from '../../logic/hierarchy/CellRegistry';
import type { DigiNode, Reading } from '../../types';
import { CIRCUIT_ART } from '../../ui/parts/circuitArt';
import { pinWord } from '../graph/picks';
import { withUnit } from '../graph/withUnit';

export interface CardPin {
  handle: string;
  name: string;
  /** Undefined while no wire is on it. */
  reading?: Reading;
}

export interface State {
  /** A word or two, such as "On". */
  state: string;
  why: string;
  /** It is a live 1. */
  isHigh?: boolean;
  /** It says what is wrong, in place of the longer warning of the simulation. */
  isProblem?: boolean;
}

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** The pins to list on the card. A part with a single pin says what it carries in its sentence. */
export function pinsOf(node: DigiNode): Pick<CardPin, 'handle' | 'name'>[] {
  const element = definitionOf(node);
  if (element) return element.pins.map(({ id, label }) => ({ handle: id, name: label }));
  if (node.type === 'subckt') return (CellRegistry.getCell(node.data.cellName ?? 'INVERTER')?.ports ?? []).map(({ name }) => ({ handle: name, name }));
  const pins = CIRCUIT_ART[node.type ?? '']?.pins ?? [];
  // Whoever leaves the bulk to DigiSim does not see its pin on the canvas either.
  const shown = pins.filter(({ terminal }) => terminal !== 'b' || !['nmos', 'pmos'].includes(node.type ?? '') || node.data.autoBulk === false);
  return shown.length < 2 ? [] : shown.map(({ terminal }) => ({ handle: terminal, name: capital(pinWord(node.type, terminal) || 'out') }));
}

const flowing = (amps: number | undefined): string => (amps && Math.abs(amps) >= 1e-12 ? `${withUnit(Math.abs(amps), 'A')} flows through it` : 'No current flows');

const UNKNOWN: Record<string, State> = {
  floating: { state: 'Not driven', why: 'No part puts a level on its wire' },
  undefined: { state: 'Undefined', why: 'Its wire has no single answer' },
  notSimulated: { state: 'Not simulated', why: '' },
};

/** What a wire carries, as a state. */
export function stateOfReading(reading: Reading): State {
  if (reading.kind === 'level') return { state: `${reading.level}`, why: '', isHigh: reading.level === 1 };
  if (reading.kind === 'voltage') return { state: withUnit(reading.volts, 'V'), why: '' };
  return UNKNOWN[reading.why];
}

function transistor({ type, data }: DigiNode, pins: readonly CardPin[]): State {
  const { region, current } = data;
  if (region === 'Cutoff') return { state: 'Off', why: 'It blocks, no current flows' };
  if (region) return { state: 'On', why: `${flowing(current)}. ${region} region` };
  const gate = pins.find(({ handle }) => handle === 'g')?.reading;
  if (!gate || (gate.kind === 'unknown' && gate.why === 'floating')) return { state: 'Nothing drives the gate', why: '', isProblem: true };
  if (data.simWarning) return { state: '', why: '' }; // The card shows the warning, which says it all.
  if (gate.kind !== 'level') return { state: 'No answer', why: 'Its gate has no clear level' };
  const isOn = (gate.level === 1) === (type === 'nmos');
  return { state: isOn ? 'On' : 'Off', why: `Gate is ${gate.level === 1 ? 'high' : 'low'}, so it ${isOn ? 'conducts' : 'blocks'}` };
}

/** Whether the solver worked on this part: only then its current means something. */
const isSolved = ({ data }: DigiNode): boolean => data.voltages !== undefined;

/**
 * Describe a part.
 * @param node - The part with its simulation results
 * @param pins - Its pins with their readings
 * @returns Its state and why
 */
export function describePart(node: DigiNode, pins: readonly CardPin[]): State {
  const { type = '', data } = node;
  const { current, voltageDrop = 0 } = data;
  if (data.notSimulated) return { ...UNKNOWN.notSimulated, why: capital(data.simWarning?.replace(/^Not simulated: /, '') ?? 'DigiSim has no model for this part of the circuit') };
  switch (type) {
    case 'nmos':
    case 'pmos':
      return transistor(node, pins);
    case 'led':
      if (!isSolved(node)) return { state: 'Dark', why: 'It is not in a closed circuit' };
      return { state: data.brightness ? 'Lit' : 'Dark', why: flowing(current) };
    case 'analogSwitch':
      return { state: data.closed ? 'Closed' : 'Open', why: isSolved(node) ? flowing(current) : 'Click it to change' };
    case 'resistor':
    case 'potentiometer':
      return isSolved(node) ? { state: withUnit(Math.abs(voltageDrop), 'V'), why: `across it. ${flowing(current)}` } : { state: 'No current', why: 'It is not in a closed circuit' };
    case 'vsource':
    case 'vdd':
      return { state: `Gives ${data.param ?? 5} V`, why: isSolved(node) ? flowing(current) : '' };
    case 'ground':
      return { state: '0 V', why: 'All voltages are measured from here' };
    case 'clockSource':
      return { state: data.value === 1 ? '1' : '0', why: 'It changes by itself', isHigh: data.value === 1 };
    case 'input':
      return { state: data.value === 1 ? '1' : '0', why: 'Click it to change', isHigh: data.value === 1 };
    case 'output':
      return data.voltages?.a === undefined ? stateOfReading(data.value === 0 || data.value === 1 ? { kind: 'level', level: data.value } : { kind: 'unknown', why: data.value === 'Z' ? 'floating' : 'undefined' }) : stateOfReading({ kind: 'voltage', volts: data.voltages.a });
    default:
      if (!type.endsWith('Gate')) return { state: '', why: '' };
      return data.value === 0 || data.value === 1 ? { state: `Gives ${data.value}`, why: '', isHigh: data.value === 1 } : { state: 'Undefined', why: 'An input has no clear level' };
  }
}
