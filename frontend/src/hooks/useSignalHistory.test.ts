/**
 * @file useSignalHistory.test.ts
 * @description Tests that the history follows the pause button and the open circuit.
 */

import { act, renderHook } from '@testing-library/react';
import type { DigiNode } from '../types';
import { useSignalHistory, useSignals } from './useSignalHistory';

const input = (value: 0 | 1): DigiNode[] => [{ id: 'A', type: 'input', position: { x: 0, y: 0 }, data: { label: 'A', value } }];

test('records while running, waits while paused, and starts again for another circuit', () => {
  const { result, rerender } = renderHook(
    ({ isRunning, circuitKey }) => {
      const history = useSignalHistory(isRunning, circuitKey);
      return { history, signals: useSignals(history) };
    },
    { initialProps: { isRunning: true, circuitKey: 'main' } }
  );
  act(() => result.current.history.record(input(0), []));
  expect(result.current.signals[0].samples).toHaveLength(1);

  rerender({ isRunning: false, circuitKey: 'main' });
  act(() => result.current.history.record(input(1), []));
  expect(result.current.signals[0].samples).toHaveLength(1);

  rerender({ isRunning: true, circuitKey: 'main' });
  act(() => result.current.history.record(input(1), []));
  expect(result.current.signals[0].samples).toHaveLength(2);

  rerender({ isRunning: true, circuitKey: 'inside an element' });
  expect(result.current.signals).toEqual([]);
});
