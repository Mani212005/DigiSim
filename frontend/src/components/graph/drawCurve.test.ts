/**
 * @file drawCurve.test.ts
 * @description Round marks on the axes, and a curve that breaks where there is no value.
 */

import { curveThrough, pointNear, ticksIn, valueRange } from './drawCurve';

const same = (value: number): number => value;
const points = (...values: (number | null)[]): { volts: number; value: number | null }[] => values.map((value, volts) => ({ volts, value }));

test.each([
  [[0, 5], [0, 1, 2, 3, 4, 5]],
  [[0, 1.8], [0, 0.5, 1, 1.5]],
  [[-0.012, 0.02], [-0.01, 0, 0.01, 0.02]],
] as [[number, number], number[]][])('marks from %j', (range, marks) => {
  expect(ticksIn(range, 5)).toEqual(marks.map((mark) => expect.closeTo(mark, 9)));
});

test('the range of the values holds 0 and ends on a mark', () => {
  expect(valueRange(points(3.2, 4.7), 5)).toEqual([0, 5]);
  expect(valueRange(points(0, 0), 5)).toEqual([0, 1]);
  expect(valueRange(points(0, 0.0181), 5)).toEqual([0, expect.closeTo(0.02, 9)]);
});

test('the line breaks at a gap, and a value alone is a dot', () => {
  expect(curveThrough(points(5, 4, null, 1, null, 0, 0), same, same)).toBe('M0.00 5.00L1.00 4.00M3.00 1.00h0M5.00 0.00L6.00 0.00');
});

test('reads the nearest point, also when the voltage goes down', () => {
  expect(pointNear(points(5, 4, null).reverse(), 1.4)).toEqual({ volts: 1, value: 4 });
});
