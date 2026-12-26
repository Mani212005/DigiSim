/**
 * @file useCanvasSimulation.test.ts
 * @description Tests when time passes on the canvas, and that it never gets in the way of an edit.
 */

import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import type { DigiEdge, DigiNode } from '../types';
import { part, wire } from '../logic/simulation/flipFlops.fixture';
import { useCanvasSimulation } from './useCanvasSimulation';

const clocked = [part('c', 'clockSource', { param: 10 }), part('out', 'output')];
const wires = [wire('c/s:clk', 'out')];

const show = (parts: DigiNode[], edges: DigiEdge[]) =>
  renderHook(
    ({ isRunning }) => {
      const [nodes, setNodes] = useState(parts);
      const simulation = useCanvasSimulation({ nodes, edges, setNodes, isRunning });
      return { ...simulation, nodes, setNodes, out: nodes.find(({ id }) => id === 'out')?.data.value };
    },
    { initialProps: { isRunning: true } }
  );
const pass = (ms: number): void => act(() => void jest.advanceTimersByTime(ms));
const setHidden = (isHidden: boolean): void => {
  jest.spyOn(document, 'visibilityState', 'get').mockReturnValue(isHidden ? 'hidden' : 'visible');
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('a clock ticks once per second, and waits while paused or hidden', () => {
  const { result, rerender } = show(clocked, wires);
  expect(result.current.fastestClock).toBe(10);
  const seen = [result.current.out];
  for (let half = 0; half < 4; half++) {
    pass(500);
    seen.push(result.current.out);
  }
  expect(seen).toEqual([1, 0, 1, 0, 1]);

  rerender({ isRunning: false });
  pass(5000);
  expect(result.current.out).toBe(1);
  rerender({ isRunning: true });
  setHidden(true);
  expect(jest.getTimerCount()).toBe(0);
  pass(5000);
  expect(result.current.out).toBe(1);
  setHidden(false);
  pass(500);
  expect(result.current.out).toBe(0);
});

test('a circuit without clocks sets no timer', () => {
  const { result } = show([part('in', 'input', { value: 1 }), part('out', 'output')], [wire('in', 'out')]);
  expect(result.current.out).toBe(1);
  expect(result.current.fastestClock).toBeUndefined();
  expect(jest.getTimerCount()).toBe(0);
});

test('a step while paused goes to the next edge, and a restart to the first', () => {
  const { result, rerender } = show(clocked, wires);
  rerender({ isRunning: false });
  act(() => result.current.step());
  expect(result.current.out).toBe(0);
  act(() => result.current.step());
  expect(result.current.out).toBe(1);
  act(() => result.current.step());
  act(() => result.current.restart());
  expect(result.current.out).toBe(1);
});

test('an edit at the moment of a tick is kept', () => {
  const { result } = show(clocked, wires);
  act(() => {
    jest.advanceTimersByTime(500);
    result.current.setNodes((nodes) => nodes.map((node) => ({ ...node, position: { x: 50, y: 50 } })));
  });
  expect(result.current.nodes.every(({ position }) => position.x === 50)).toBe(true);
  expect(result.current.out).toBe(0);
});
