/**
 * @file fields.ts
 * @description The values of each kind of part that the user can change on its card.
 */

import type { NodeData } from '../../types';

export interface Field {
  key: 'param' | 'percent' | 'width' | 'length';
  name: string;
  unit: string;
  /** Value of a new part. */
  fallback: number;
  /** Ends of the slider. The number may go beyond, but not below `min`. */
  range: [low: number, high: number];
  min?: number;
  step: number;
  /** For values that people think of in tens and thousands. */
  isLog?: boolean;
}

const volts: Field = { key: 'param', name: 'Voltage', unit: 'V', fallback: 5, range: [0, 12], step: 0.1 };
const width: Field = { key: 'width', name: 'Width', unit: 'µm', fallback: 1.2, range: [0.2, 10], min: 0.05, step: 0.1 };
const length: Field = { key: 'length', name: 'Length', unit: 'µm', fallback: 0.18, range: [0.05, 1], min: 0.01, step: 0.01 };

export const FIELDS: Record<string, Field[]> = {
  vsource: [volts],
  vdd: [volts],
  clockSource: [{ key: 'param', name: 'Frequency', unit: 'MHz', fallback: 10, range: [1, 1000], min: 1, step: 1, isLog: true }],
  resistor: [{ key: 'param', name: 'Resistance', unit: 'Ω', fallback: 220, range: [1, 1e6], min: 1, step: 1, isLog: true }],
  potentiometer: [
    { key: 'param', name: 'Resistance', unit: 'Ω', fallback: 10000, range: [1, 1e6], min: 1, step: 1, isLog: true },
    { key: 'percent', name: 'Wiper', unit: '%', fallback: 50, range: [0, 100], min: 0, step: 1 },
  ],
  capacitor: [{ key: 'param', name: 'Capacitance', unit: 'pF', fallback: 10, range: [0.1, 1e4], min: 0.1, step: 0.1, isLog: true }],
  inductor: [{ key: 'param', name: 'Inductance', unit: 'nH', fallback: 100, range: [1, 1e5], min: 1, step: 1, isLog: true }],
  nmos: [width, length],
  pmos: [{ ...width, fallback: 2.4 }, length],
};

export const valueIn = ({ key, fallback }: Field, data: NodeData): number => data[key] ?? fallback;

/** Where a value is on the slider, from 0 to 1. */
export function shareOf({ range: [low, high], isLog }: Field, value: number): number {
  const share = isLog ? Math.log(Math.max(value, low) / low) / Math.log(high / low) : (value - low) / (high - low);
  return Math.max(0, Math.min(1, share));
}

/** The value at a place on the slider: two figures on a slider for tens and thousands, else whole steps. */
export function valueAt({ range: [low, high], step, isLog }: Field, share: number): number {
  if (isLog) return Number((low * (high / low) ** share).toPrecision(2));
  return Number((Math.round((low + share * (high - low)) / step) * step).toFixed(4));
}
