/**
 * @file highVolts.ts
 * @description The voltage behind a logic 1. Between gates a level is enough, but a resistor or an LED
 * on an Input, a gate or a clock needs volts. The supply on the canvas sets them. Without one it is
 * 5 V, unless the user chose another voltage.
 */

import type { DigiNode } from '../../types';
import { ELEMENT } from '../library/elements';
import { isClock } from '../simulation/clocks';
import { isSupply, supplyVolts } from './supplies';

const DEFAULT_VOLTS = 5;

/** Parts of the high voltage from which a voltage is a clear 1, and up to which it is a clear 0. */
const CLEAR_1 = 0.7;
const CLEAR_0 = 0.3;

/**
 * Take a voltage for a level.
 * @param volts - Volts on a wire
 * @param high - Volts of a logic 1
 * @returns The level, or 'X' in between
 */
export const levelOfVolts = (volts: number, high: number): 0 | 1 | 'X' =>
  volts <= CLEAR_0 * high ? 0 : volts >= CLEAR_1 * high ? 1 : 'X';

const isDriver = (node: DigiNode): boolean =>
  node.type === 'input' || node.type === ELEMENT || isClock(node) || (node.type?.endsWith('Gate') ?? false);

const highest = (volts: number[]): number | undefined => {
  const most = Math.max(...volts);
  return most > 0 ? most : undefined;
};

/** Volts of the supply on the canvas, if there is one: a supply symbol, or else a voltage source. */
export const railVolts = (nodes: DigiNode[]): number | undefined =>
  highest(nodes.filter(isSupply).map(supplyVolts)) ??
  highest(nodes.filter(({ type }) => type === 'vsource').map(({ data }) => data.param ?? DEFAULT_VOLTS));

/** Volts of a logic 1. The user's choice is kept on the parts that drive, so it is saved and undone with them. */
export const highVolts = (nodes: DigiNode[]): number =>
  railVolts(nodes) ?? nodes.find((node) => isDriver(node) && node.data.highVolts)?.data.highVolts ?? DEFAULT_VOLTS;

/** Choose the volts of a logic 1 for a circuit without a supply. */
export const withHighVolts = (nodes: DigiNode[], volts: number): DigiNode[] =>
  nodes.map((node) => (isDriver(node) ? { ...node, data: { ...node.data, highVolts: volts } } : node));

/** Whether the volts of a logic 1 can matter: some part drives, and another one takes volts. */
export const usesHighVolts = (nodes: DigiNode[]): boolean =>
  nodes.some(isDriver) && nodes.some(({ type }) => ['resistor', 'led', 'analogSwitch', 'potentiometer'].includes(type ?? ''));
