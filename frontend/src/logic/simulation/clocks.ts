/**
 * @file clocks.ts
 * @description What changes with time: clocks and blinking board pins. A clock of some megahertz is
 * far too fast to see, so circuit time runs in slow motion: the fastest clock does one cycle per
 * second on screen, and slower ones keep their ratio to it. Board pins blink in real seconds.
 */

import type { CustomComponentDefinition, DigiNode } from '../../types';
import { ELEMENT } from '../library/elements';
import { findElement, perLibrary } from '../library/personalLibrary';

/** Both counts start at 0 and stand still while the simulation is paused. */
export interface SimulationTime {
  /** Seconds on screen, for board pins. */
  seconds: number;
  /** Microseconds in the circuit, for clocks. */
  micros: number;
}

/** How fast each thing goes that changes with time, without repeats. */
export interface Timers {
  /** Clocks, in megahertz. */
  clocks: number[];
  /** Blinking board pins, in hertz. */
  pins: number[];
}

export const START: SimulationTime = { seconds: 0, micros: 0 };
/** Cycles per second on screen of the fastest clock. Slow enough to follow, and not to flash. */
export const SHOWN_CYCLES_PER_SECOND = 1;
/** Part of half a cycle that rounding may cost. */
const ROUNDING = 1e-6;
const NONE: Timers = { clocks: [], pins: [] };

/** Half cycles done at a time. */
const halfCycles = (time: number, rate: number): number => Math.floor(time * rate * 2 + ROUNDING);

/** Whether something that goes on and off is on. It starts on. */
export const isOnAt = (time: number, rate: number): boolean => halfCycles(time, rate) % 2 === 0;

/** The current clock part, and the one of old circuits. */
export const isClock = ({ type }: DigiNode): boolean => type === 'clock' || type === 'clockSource';

/** Frequency of a clock in megahertz. */
const megahertz = (clock: DigiNode): number => (Number(clock.data.param) > 0 ? Number(clock.data.param) : 1);

/** Level a clock drives. */
export const clockLevel = (clock: DigiNode, { micros }: SimulationTime): 0 | 1 => (isOnAt(micros, megahertz(clock)) ? 1 : 0);

/**
 * Find what changes with time, also inside elements.
 * @param nodes - Parts
 * @returns Their rates
 */
export function timersIn(nodes: DigiNode[]): Timers {
  const clocks = new Set<number>();
  const pins = new Set<number>();
  for (const node of nodes) {
    if (isClock(node)) clocks.add(megahertz(node));
    for (const { mode, hz = 1 } of Object.values(node.data.pinConfig ?? {})) if (mode === 'blink' && hz > 0) pins.add(hz);
    const element = node.type === ELEMENT ? findElement(node.data.subcircuitRef) : undefined;
    if (!element) continue;
    const inside = timersOf(element);
    inside.clocks.forEach((rate) => clocks.add(rate));
    inside.pins.forEach((rate) => pins.add(rate));
  }
  return { clocks: Array.from(clocks), pins: Array.from(pins) };
}

/** What changes with time inside an element, directly or nested. */
export const timersOf: (element: CustomComponentDefinition) => Timers = perLibrary(({ subcircuit }) => timersIn(subcircuit.nodes), NONE);

/** When the first of these goes on or off next. */
const nextFlip = (time: number, rates: number[]): number =>
  Math.min(...rates.map((rate) => (halfCycles(time, rate) + 1) / (rate * 2)));

/**
 * Go to the next moment at which something goes on or off. Never past one, so a counter misses nothing.
 * @param time - Now
 * @param timers - What changes with time
 * @returns That moment, and the seconds on screen until then; infinitely long when nothing changes
 */
export function nextMoment(time: SimulationTime, { clocks, pins }: Timers): { time: SimulationTime; delay: number } {
  const microsPerSecond = SHOWN_CYCLES_PER_SECOND / Math.max(...clocks);
  const clockAt = nextFlip(time.micros, clocks);
  const pinAt = nextFlip(time.seconds, pins);
  const clockWait = clocks.length > 0 ? (clockAt - time.micros) / microsPerSecond : Infinity;
  const pinWait = pinAt - time.seconds;
  const delay = Math.min(clockWait, pinWait);
  if (delay === Infinity) return { time, delay };
  return {
    delay,
    time: {
      seconds: pinWait <= delay ? pinAt : time.seconds + delay,
      micros: clockWait <= delay ? clockAt : clocks.length > 0 ? time.micros + delay * microsPerSecond : time.micros,
    },
  };
}
