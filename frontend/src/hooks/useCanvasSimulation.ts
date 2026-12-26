/**
 * @file useCanvasSimulation.ts
 * @description Runs the canvas: solves it after every change, and lets time pass while something in
 * it depends on time. Never makes an undo step.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { DigiEdge, DigiNode } from '../types';
import { createSimulationSession } from '../logic/simulation';
import { nextMoment, START, timersIn } from '../logic/simulation/clocks';
import type { Timers } from '../logic/simulation/clocks';
import { withoutResults } from '../logic/simulation/liveState';
import { usePageVisible } from './usePageVisible';

/** Shortest time between two moments, which leaves the page time for everything else. */
const MIN_WAIT_MS = 100;

interface Options {
  nodes: DigiNode[];
  edges: DigiEdge[];
  setNodes: Dispatch<SetStateAction<DigiNode[]>>;
  /** False while paused: nothing is solved and time stands still. */
  isRunning: boolean;
  /** Called with the circuit once a solve changed nothing more. Has to stay the same function. */
  onSettled?: (nodes: DigiNode[], edges: DigiEdge[]) => void;
}

export interface CanvasSimulation {
  /** Frequency in megahertz of the fastest clock, which sets the speed of the slow motion. */
  fastestClock?: number;
  /** Go to the next moment at which a clock or a pin changes, also while paused. */
  step: () => void;
  /** Start again at 0, with every latch forgotten. */
  restart: () => void;
}

/**
 * Simulate the circuit on the canvas.
 * @param options - The canvas, and whether it runs
 * @returns The speed of its clocks, and the ways to step and restart
 */
export function useCanvasSimulation({ nodes, edges, setNodes, isRunning, onSettled }: Options): CanvasSimulation {
  const [time, setTime] = useState(START);
  const isVisible = usePageVisible();
  // As text, because the parts are new objects after every solve.
  const rates = JSON.stringify(timersIn(nodes));
  const timers = useMemo(() => JSON.parse(rates) as Timers, [rates]);

  useEffect(() => {
    if (!isRunning || !isVisible) return undefined;
    const next = nextMoment(time, timers);
    if (next.delay === Infinity) return undefined;
    const timer = setTimeout(() => setTime(next.time), Math.max(MIN_WAIT_MS, next.delay * 1000));
    return () => clearTimeout(timer);
  }, [time, timers, isRunning, isVisible]);

  const [solve] = useState(createSimulationSession);
  /** The last moment that was solved completely. A step while paused gives a new one. */
  const solved = useRef(time);
  useEffect(() => {
    if (!isRunning && solved.current === time) return;
    const result = solve(nodes, edges, time);
    if (result !== nodes) {
      // An edit made in the meantime wins. It is solved right after.
      setNodes((current) => (current === nodes ? result : current));
    } else {
      solved.current = time;
      onSettled?.(nodes, edges);
    }
  }, [solve, nodes, edges, setNodes, time, isRunning, onSettled]);

  const step = useCallback(() => setTime((now) => ({ ...nextMoment(now, timers).time })), [timers]);
  const restart = useCallback(() => {
    setNodes(withoutResults);
    setTime({ ...START });
  }, [setNodes]);

  return { fastestClock: timers.clocks.length > 0 ? Math.max(...timers.clocks) : undefined, step, restart };
}
