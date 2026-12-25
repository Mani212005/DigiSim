/**
 * @file fitCircuit.test.ts
 * @description The fitted circuit stays clear of what lies over the canvas.
 */

import type { Node, ReactFlowInstance, Viewport } from 'reactflow';
import { fitCircuit } from './fitCircuit';

const part = (x: number, y: number): Node => ({ id: `${x}-${y}`, position: { x, y }, width: 100, height: 60, data: {} });

/** Fit the parts and return where the canvas went. */
function viewAfterFit(nodes: Node[], width: number, height: number): Viewport | undefined {
  const setViewport = jest.fn();
  fitCircuit({ getNodes: () => nodes, setViewport } as unknown as ReactFlowInstance, { width, height });
  return setViewport.mock.calls[0]?.[0];
}

test.each([
  [1440, 760, 0],
  [390, 720, 90],
])('at %i x %i every part is above the bar and below the words on top', (width, height, above) => {
  const view = viewAfterFit([part(0, 0), part(900, 700)], width, height)!;
  expect(view.y).toBeGreaterThanOrEqual(above);
  expect(view.y + 760 * view.zoom).toBeLessThanOrEqual(height - 150);
  expect(view.x).toBeGreaterThanOrEqual(0);
  expect(view.x + 1000 * view.zoom).toBeLessThanOrEqual(width);
});

test('one part is not blown up', () => {
  expect(viewAfterFit([part(0, 0)], 1440, 760)!.zoom).toBe(1.5);
});

test('an empty canvas and one without a size stay as they are', () => {
  expect(viewAfterFit([], 1440, 760)).toBeUndefined();
  expect(viewAfterFit([part(0, 0)], 0, 0)).toBeUndefined();
});
