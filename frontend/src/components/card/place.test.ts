/**
 * @file place.test.ts
 * @description The card never hides its own part, keeps off the others and stays where it is unless that helps.
 */

import { joiningLine, placeCard, shortestLine, viewBeside } from './place';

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

test('the line ends at the name when that is in front of the part', () => {
  const name = { x: 774, y: 310, width: 126, height: 34 };
  expect(shortestLine({ ...card, x: 924, y: 200 }, [part, name])).toMatch(/L900 /);
});

describe('the view on a phone', () => {
  const free = { x: 14, y: 48, width: 360, height: 300 };
  const view = { x: 0, y: 0, zoom: 1 };
  const onScreen = (box: typeof part, { x, y, zoom }: typeof view): number[] => [box.x * zoom + x, box.y * zoom + y, (box.x + box.width) * zoom + x, (box.y + box.height) * zoom + y];
  const isFree = (box: typeof part, to: typeof view): boolean => {
    const [left, top, right, bottom] = onScreen(box, to);
    return left >= free.x - 0.01 && top >= free.y - 0.01 && right <= free.x + free.width + 0.01 && bottom <= free.y + free.height + 0.01;
  };

  test('stays when all is free already', () => {
    expect(viewBeside({ ...part, x: 100, y: 100 }, [{ ...part, x: 200, y: 200 }], [], free, view)).toEqual(view);
  });

  test('brings the part and its neighbours above the card, smaller if need be', () => {
    const [own, near] = [{ ...part, x: 100, y: 500 }, { ...part, x: 100, y: 150 }];
    const to = viewBeside(own, [near], [], free, view);
    expect(to.zoom).toBeLessThan(1);
    expect([own, near].every((box) => isFree(box, to))).toBe(true);
  });

  test('leaves out a neighbour that is too far away', () => {
    const [own, near, far] = [{ ...part, x: 100, y: 500 }, { ...part, x: 200, y: 400 }, { ...part, x: 4000, y: 500 }];
    const to = viewBeside(own, [far, near], [], free, view);
    expect(to.zoom).toBe(1);
    expect([own, near].every((box) => isFree(box, to))).toBe(true);
  });

  test('shows more of the circuit where that costs nothing', () => {
    const [own, other, far] = [{ ...part, x: 100, y: 500 }, { ...part, x: 100, y: 300 }, { ...part, x: 100, y: 0 }];
    const to = viewBeside(own, [], [other, far], free, view);
    expect(to.zoom).toBe(1);
    expect([own, other, far].map((box) => isFree(box, to))).toEqual([true, true, false]);
  });
});
