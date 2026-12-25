/**
 * @file useSignalHistory.ts
 * @description The history of every Input and Output on the canvas, for drawing signals over time.
 */

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createSignalHistory } from '../logic/simulation/signalHistory';
import type { SignalHistory } from '../logic/simulation/signalHistory';

/**
 * Keep the history of the canvas. Whoever runs the solver calls `record` once a run changed nothing
 * more, so that a flipped input and the outputs behind it change at the same time. This has to be
 * called before the effect that records, so that a new circuit starts with an empty history.
 * @param isRunning - False while the simulation is paused: the clock stands still
 * @param circuitKey - Names the circuit: a project, or the inside of an element. Another name starts again
 * @returns The history. A component that draws it reads it with `useSignals`
 */
export function useSignalHistory(isRunning: boolean, circuitKey: string): SignalHistory {
  const [history] = useState(() => createSignalHistory());
  useEffect(() => history.setRunning(isRunning), [history, isRunning]);
  useEffect(() => history.clear(), [history, circuitKey]);
  return history;
}

/** The recorded signals, up to date. Only the component that asks for them draws again. */
export const useSignals = (history: SignalHistory): ReturnType<SignalHistory['signals']> =>
  useSyncExternalStore(history.subscribe, history.signals);
