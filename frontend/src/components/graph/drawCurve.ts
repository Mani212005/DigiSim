/**
 * @file drawCurve.ts
 * @description Axes and lines for a curve of values against volts. Where there is no value the line
 * breaks, and nothing is drawn across.
 */

import type { SweepPoint } from '../../logic/simulation/sweep';
import type { Range } from './drawSignal';

/** Steps that are easy to read, times a power of ten. */
const STEPS = [1, 2, 5, 10];

/**
 * Round values to mark on an axis.
 * @param range - Lowest and highest value
 * @param most - How many steps there may be at most
 * @returns The marks inside the range
 */
export function ticksIn([low, high]: Range, most: number): number[] {
  const least = (high - low) / most;
  const power = 10 ** Math.floor(Math.log10(least));
  const step = STEPS.find((one) => one * power >= least * 0.999)! * power;
  const first = Math.ceil(low / step - 1e-6);
  const count = Math.floor(high / step + 1e-6) - first + 1;
  return Array.from({ length: count }, (_, nth) => (first + nth) * step);
}

/** The range that holds 0 and every value, with a mark at both ends. */
export function valueRange(points: readonly SweepPoint[], most: number): Range {
  const values = points.map(({ value }) => value ?? 0);
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  // What solving leaves over around 0 is not a curve.
  if (high - low < 1e-15) return [0, 1];
  const marks = ticksIn([low, high], most);
  const step = marks[1] - marks[0];
  return [Math.floor(low / step + 1e-6) * step, Math.ceil(high / step - 1e-6) * step];
}

/**
 * The curve.
 * @param points - Values in order
 * @param x - Place of a voltage
 * @param y - Place of a value
 * @returns Data for an SVG path
 */
export function curveThrough(points: readonly SweepPoint[], x: (volts: number) => number, y: (value: number) => number): string {
  return points
    .map(({ volts, value }, nth) => {
      if (value === null) return '';
      const isStart = nth === 0 || points[nth - 1].value === null;
      // A value between two gaps is a dot: a line without length, with round ends.
      const isAlone = isStart && (points[nth + 1]?.value ?? null) === null;
      return `${isStart ? 'M' : 'L'}${x(volts).toFixed(2)} ${y(value).toFixed(2)}${isAlone ? 'h0' : ''}`;
    })
    .join('');
}

/** The point nearest to a voltage. */
export const pointNear = (points: readonly SweepPoint[], volts: number): SweepPoint =>
  points.reduce((best, point) => (Math.abs(point.volts - volts) < Math.abs(best.volts - volts) ? point : best));
