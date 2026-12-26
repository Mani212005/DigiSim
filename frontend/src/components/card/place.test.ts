/**
 * @file place.test.ts
 * @description The card never hides its own part, keeps off the others and stays where it is unless that helps.
 */

import { joiningLine, placeCard } from './place';

const card = { width: 256, height: 230 };
const room = { x: 16, y: 48, width: 1408, height: 660 };
const part = { x: 700, y: 300, width: 60, height: 60 };
const isApart = (at: { x: number; y: number }, box = part): boolean =>
  at.x + card.width <= box.x || at.x >= box.x + box.width || at.y + card.height <= box.y || at.y >= box.y + box.height;

test('stands beside the part, inside the canvas', () => {
  const at = placeCard(card, part, [], room);
  expect(isApart(at)).toBe(true);
  expect(at.x).toBeGreaterThanOrEqual(room.x);
  expect(at.y + card.height).toBeLessThanOrEqual(room.y + room.height);
});

test.each([[20, 60], [1360, 60], [20, 640], [1360, 640]])('does not hide a part in the corner at %i, %i', (x, y) => {
  expect(isApart(placeCard(card, { ...part, x, y }, [], room), { ...part, x, y })).toBe(true);
});

test('keeps off another part, and goes to the free side', () => {
  const right = { x: 780, y: 200, width: 320, height: 320, weight: 500 };
  expect(isApart(placeCard(card, part, [right], room), right)).toBe(true);
});

test('stays where it is for a small gain', () => {
  const last = placeCard(card, part, [], room);
  const inTheWay = { x: last.x, y: last.y, width: 20, height: 20, weight: 10 };
  expect(placeCard(card, part, [inTheWay], room, last).spot).toBe(last.spot);
  expect(placeCard(card, part, [{ ...inTheWay, weight: 400 }], room, last).spot).not.toBe(last.spot);
});

test('a line joins them only when they are near', () => {
  expect(joiningLine({ ...card, x: 800, y: 200 }, part)).toMatch(/^M800 .*L760 /);
  expect(joiningLine({ ...card, x: 1100, y: 200 }, part)).toBeUndefined();
});
