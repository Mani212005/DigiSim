/**
 * @file withUnit.ts
 * @description Voltages and currents in words.
 */

const PREFIXES: [number, string][] = [[1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
/** Volts below this are what is left over from solving. */
const NO_VOLTS = 1e-6;

/** Three figures and a unit, such as 13.6 mA. */
export function withUnit(value: number, unit: 'V' | 'A'): string {
  if (unit === 'V' && Math.abs(value) < NO_VOLTS) return '0 V';
  const [size, prefix] = PREFIXES.find(([least]) => Math.abs(value) >= least) ?? [Infinity, ''];
  return `${Number((value / size).toPrecision(3))} ${prefix}${unit}`;
}

/** Words for the marks of one axis: all with the prefix that suits its largest value. */
export function axisWords(largest: number, unit: 'V' | 'A'): (value: number) => string {
  // The parts on the canvas give their volts without a prefix, so the axis does too.
  const [size, prefix] = (unit === 'A' && PREFIXES.find(([least]) => largest >= least)) || PREFIXES[0];
  return (value) => `${Number((value / size).toPrecision(3))} ${prefix}${unit}`;
}
