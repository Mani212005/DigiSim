/**
 * @file useSignalHistory.ts
 * @description The history of the signals on the canvas, for drawing them over time.
 */

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createSignalHistory } from '../logic/simulation/signalHistory';
import type { SignalHistory } from '../logic/simulation/signalHistory';
import { usePageVisible } from './usePageVisible';

/**
 * Keep the history of the canvas. Whoever runs the solver calls `record` once a run changed nothing
 * more, so that a flipped input and the outputs behind it change at the same time. This has to be
 * called before the effect that records, so that a new circuit starts with an empty history.
 * @param isRunning - False while the simulation is paused: the clock stands still, as it does while the tab is hidden
 * @param circuitKey - Names the circuit: a project, or the inside of an element. Another name starts again
 * @returns The history. A component that draws it reads it with `useSignals`
 */
export function useSignalHistory(isRunning: boolean, circuitKey: string): SignalHistory {
  const [history] = useState(() => createSignalHistory());
  const isVisible = usePageVisible();
  useEffect(() => history.setRunning(isRunning && isVisible), [history, isRunning, isVisible]);
  useEffect(() => history.clear(), [history, circuitKey]);
  return history;
}

/** The recorded signals, up to date. Only the component that asks for them draws again. */
export const useSignals = (history: SignalHistory): ReturnType<SignalHistory['signals']> =>
  useSyncExternalStore(history.subscribe, history.signals);

/** What the user picked to record, up to date. */
export const useWatched = (history: SignalHistory): ReturnType<SignalHistory['watched']> =>
  useSyncExternalStore(history.subscribe, history.watched);
