/**
 * @file partValues.ts
 * @description The value written beside a part, and what the simulation reads on it.
 */

import type { NodeData } from '../../types';

/** Smallest current worth showing, in amperes. */
const SMALLEST_SHOWN = 5e-8;

/** Round to at most two decimals, without zeros at the end. */
const short = (value: number): string => String(Number(value.toFixed(2)));

/** A resistance with its unit, such as 4.7 kΩ. */
export function ohms(value: number): string {
  if (value >= 1e6) return `${short(value / 1e6)} MΩ`;
  return value >= 1000 ? `${short(value / 1000)} kΩ` : `${short(value)} Ω`;
}

/** A current with its unit, or nothing when it is too small to matter. */
export function amperes(value: number | undefined): string | undefined {
  if (value === undefined || Math.abs(value) < SMALLEST_SHOWN) return undefined;
  return Math.abs(value) < 1e-3 ? `${(value * 1e6).toFixed(1)} µA` : `${(value * 1000).toFixed(1)} mA`;
}

const VALUES: Record<string, (data: NodeData) => string> = {
  vsource: ({ param = 5 }) => `${param} V`,
  vdd: ({ param = 5 }) => `${param} V`,
  clockSource: ({ param = 10 }) => `${param} MHz`,
  resistor: ({ param = 220 }) => ohms(param),
  capacitor: ({ param = 10 }) => `${param} pF`,
  inductor: ({ param = 100 }) => `${param} nH`,
  potentiometer: ({ param = 10000, percent = 50 }) => ohms((param * percent) / 100),
  nmos: ({ width = 1.2, length = 0.18 }) => `${width} / ${length} µm`,
  pmos: ({ width = 2.4, length = 0.18 }) => `${width} / ${length} µm`,
};

/** The value of a part, for a type that has one. */
export const valueOf = (type: string, data: NodeData): string | undefined => VALUES[type]?.(data);

/** What the simulation says about a part: how a transistor works now, or the current through it. */
export const readingOf = ({ region, current }: NodeData): string | undefined => region ?? amperes(current);
