/**
 * @file freeSpot.test.ts
 * @description A part that is added without a place never lands on another one while there is room.
 */

import { freeSpot } from './freeSpot';
import type { Area } from './freeSpot';

const VIEW: Area = { left: 0, top: 0, right: 1000, bottom: 700 };
const box = (left: number, top: number, width: number, height: number): Area => ({ left, top, right: left + width, bottom: top + height });

test('the first part goes to the middle', () => {
  expect(freeSpot(VIEW, [])).toEqual({ x: 454, y: 310 });
});

test('later ones go beside each other, off the wires', () => {
  const taken = [box(0, 340, 1000, 0)];
  for (let nth = 0; nth < 6; nth++) {
    const { x, y } = freeSpot(VIEW, taken);
    const part = box(x, y, 92, 80);
    expect(taken.every((other) => part.right <= other.left || other.right <= part.left || part.bottom <= other.top || other.bottom <= part.top)).toBe(true);
    taken.push(part);
  }
});

test('without any room it is the middle', () => {
  expect(freeSpot(VIEW, [VIEW])).toEqual({ x: 454, y: 310 });
});
