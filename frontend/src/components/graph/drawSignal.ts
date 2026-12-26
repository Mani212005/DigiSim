/**
 * @file drawSignal.ts
 * @description Turns a recorded signal into lines. A reading holds until the next one, so every line
 * is made of level pieces: nothing is drawn that was not recorded.
 */

import type { Measurement, Sample, Signal } from '../../logic/simulation/signalHistory';

/** Part of a line on which the reading stays the same. Times in seconds. */
export interface Piece {
  from: number;
  to: number;
  reading: Measurement;
}

/** Lowest and highest value of the drawing. */
export type Range = [low: number, high: number];

/** Seconds the graph shows. */
export const SHOWN_SECONDS = 10;

/** The stretch of time to draw. It fills up first and then moves along. */
export const shownTime = (now: number): Range => [Math.max(0, now - SHOWN_SECONDS), Math.max(SHOWN_SECONDS, now)];

/** What a signal read at a moment, or undefined before its first reading. */
export function readingAt(samples: readonly Sample[], time: number): Measurement | undefined {
  let found: Measurement | undefined;
  for (const sample of samples) {
    if (sample.time > time) break;
    found = sample.reading;
  }
  return found;
}

/**
 * Cut a signal to the time that is shown.
 * @param samples - Its readings, oldest first
 * @param from - Start of the drawing
 * @param now - Until when there are readings
 */
export function piecesOf(samples: readonly Sample[], from: number, now: number): Piece[] {
  return samples
    .map(({ time, reading }, nth) => ({ from: Math.max(from, time), to: Math.min(now, samples[nth + 1]?.time ?? now), reading }))
    .filter((piece) => piece.to > piece.from);
}

/** The number to draw, or undefined where the reading is not a number. */
export function valueOf(reading: Measurement): number | undefined {
  if (reading.kind === 'level') return reading.level;
  if (reading.kind === 'voltage') return reading.volts;
  return reading.kind === 'current' ? reading.amps : undefined;
}

/** The range that holds 0 and everything these signals read. */
function rangeOf(signals: readonly Signal[]): Range {
  const values = signals.flatMap(({ samples }) => samples.map(({ reading }) => valueOf(reading) ?? 0));
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  return low === high ? [0, 1] : [low, high];
}

const holdsVolts = ({ samples }: Signal): boolean => samples.some(({ reading }) => reading.kind === 'voltage');

/**
 * The range of every signal. All voltages share one, so that a higher line is a higher voltage.
 * @returns Ranges by signal id
 */
export function rangesOf(signals: readonly Signal[]): Map<string, Range> {
  const volts = rangeOf(signals.filter(holdsVolts));
  return new Map(signals.map((signal) => [signal.id, holdsVolts(signal) ? volts : signal.type === 'current' ? rangeOf([signal]) : [0, 1]]));
}

/**
 * Lines through the pieces, with a gap where nothing is known.
 * @param pieces - What to draw
 * @param x - Place of a moment
 * @param y - Place of a value
 * @returns Data for an SVG path
 */
export function lineThrough(pieces: Piece[], x: (time: number) => number, y: (value: number) => number): string {
  let isJoined = false;
  return pieces
    .map(({ from, to, reading }) => {
      const value = valueOf(reading);
      const isAfterGap = !isJoined;
      isJoined = value !== undefined;
      return value === undefined ? '' : `${isAfterGap ? 'M' : 'L'}${x(from).toFixed(2)} ${y(value).toFixed(2)}H${x(to).toFixed(2)}`;
    })
    .join('');
}
