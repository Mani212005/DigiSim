/**
 * @file drawSignal.test.ts
 * @description The lines of the graph hold every reading until the next, and leave a gap where nothing is known.
 */

import type { Measurement, Signal } from '../../logic/simulation/signalHistory';
import { lineThrough, piecesOf, rangesOf, readingAt, shownTime } from './drawSignal';

const volts = (value: number): Measurement => ({ kind: 'voltage', volts: value });
const floating: Measurement = { kind: 'unknown', why: 'floating' };
const samples = [
  { time: 1, reading: volts(0) },
  { time: 4, reading: volts(5) },
  { time: 6, reading: floating },
  { time: 7, reading: volts(5) },
];
const signal = (id: string, type: Signal['type'], ...readings: Measurement[]): Signal => ({ id, label: id, type, samples: readings.map((reading, time) => ({ time, reading })) });

test('the time fills up first and then moves along', () => {
  expect(shownTime(3)).toEqual([0, 10]);
  expect(shownTime(14)).toEqual([4, 14]);
});

test('a reading holds until the next one', () => {
  expect(readingAt(samples, 0.5)).toBeUndefined();
  expect(readingAt(samples, 3.9)).toEqual(volts(0));
  expect(readingAt(samples, 100)).toEqual(volts(5));
});

test('a signal is cut to the time that is shown', () => {
  expect(piecesOf(samples, 2, 5)).toEqual([
    { from: 2, to: 4, reading: volts(0) },
    { from: 4, to: 5, reading: volts(5) },
  ]);
});

test('a line goes straight up and down, and stops where nothing is known', () => {
  const path = lineThrough(piecesOf(samples, 0, 8), (time) => time, (value) => value);
  expect(path).toBe('M1.00 0.00H4.00L4.00 5.00H6.00M7.00 5.00H8.00');
});

test('voltages share a range, a current has its own, and a steady 0 still has a height', () => {
  const ranges = rangesOf([
    signal('a', 'pin', volts(5)),
    signal('b', 'pin', volts(-1)),
    signal('i', 'current', { kind: 'current', amps: 0.02 }),
    signal('n', 'current', { kind: 'current', amps: 0 }),
    signal('in', 'input', { kind: 'level', level: 0 }),
  ]);
  expect(Object.fromEntries(ranges)).toEqual({ a: [-1, 5], b: [-1, 5], i: [0, 0.02], n: [0, 1], in: [0, 1] });
});
