/**
 * @file fitCircuit.test.ts
 * @description The fitted circuit stays clear of what lies over the canvas, names included.
 */

import { boxAround, viewOf } from './fitCircuit';

const circuit = { x: 0, y: 0, width: 1000, height: 760 };

test.each([
  [1440, 760, 0],
  [390, 720, 90],
])('at %i x %i the circuit is above the bar and below the words on top', (width, height, above) => {
  const view = viewOf(circuit, { width, height })!;
  expect(view.y).toBeGreaterThanOrEqual(above);
  expect(view.y + circuit.height * view.zoom).toBeLessThanOrEqual(height - 150);
  expect(view.x).toBeGreaterThanOrEqual(0);
  expect(view.x + circuit.width * view.zoom).toBeLessThanOrEqual(width);
});

test('stays above a card that covers more of the foot', () => {
  const view = viewOf(circuit, { width: 390, height: 720, below: 320 })!;
  expect(view.y + circuit.height * view.zoom).toBeLessThanOrEqual(400);
});

test('one part is not blown up, and a canvas without a size stays as it is', () => {
  expect(viewOf({ x: 0, y: 0, width: 100, height: 60 }, { width: 1440, height: 760 })!.zoom).toBe(1.5);
  expect(viewOf(circuit, { width: 0, height: 0 })).toBeUndefined();
});

test('the box holds a name that hangs out of its part, and skips what is hidden', () => {
  const part = { left: 100, top: 100, right: 130, bottom: 124 };
  const name = { left: 136, top: 98, right: 210, bottom: 112 };
  const hidden = { left: 0, top: 0, right: 0, bottom: 0 };
  expect(boxAround([part, name, hidden])).toEqual({ x: 100, y: 98, width: 110, height: 26 });
  expect(boxAround([hidden])).toBeUndefined();
});
