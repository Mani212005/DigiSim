/**
 * @file place.ts
 * @description Finds the place beside the selection where the card hides the least, the thin line that
 * joins the two, and on a small screen the view in which the card hides neither the part nor what is
 * wired to it.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Something the card should not hide. The weight says how bad it is to hide all of it. */
export interface Obstacle extends Box {
  weight: number;
}

export interface Place {
  x: number;
  y: number;
  /** Which of the candidates this is, so that the next search can prefer to stay. */
  spot: number;
}

/** Between the card and what it belongs to. */
const GAP = 24;
/** What stands on the canvas keeps this distance to the card. */
const AIR = 10;
/** Another spot has to be this much better before the card moves there. */
const STAY = 25;
/** Never hide what the card belongs to: it may be a switch that is pressed again and again. */
const OWN = 2000;
/** Below this the names are hard to read: no neighbour is worth it. */
const LEAST_ZOOM = 0.6;

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
const shared = (from: number, size: number, otherFrom: number, otherSize: number): number =>
  Math.max(0, Math.min(from + size, otherFrom + otherSize) - Math.max(from, otherFrom));

/** Share of an obstacle that a card hides. Wires are boxes without a height or a width. */
function hidden(card: Box, thing: Box): number {
  const across = shared(card.x - AIR, card.width + 2 * AIR, thing.x, Math.max(1, thing.width)) / Math.max(1, thing.width);
  const down = shared(card.y - AIR, card.height + 2 * AIR, thing.y, Math.max(1, thing.height)) / Math.max(1, thing.height);
  return across * down;
}

/**
 * Find the best place.
 * @param size - Width and height of the card
 * @param around - The selection with its words
 * @param obstacles - Parts, their words, and wires
 * @param room - Where the card may be
 * @param last - Where it was for the same selection
 * @returns The place with the lowest cost
 */
export function placeCard({ width, height }: Pick<Box, 'width' | 'height'>, around: Box, obstacles: readonly Obstacle[], room: Box, last?: Place): Place {
  const right = around.x + around.width;
  const bottom = around.y + around.height;
  const [middleX, middleY] = [around.x + around.width / 2, around.y + around.height / 2];
  // Around the selection, or along the edges of the canvas when it is crowded.
  const xs = [right + GAP, around.x - width - GAP, middleX - width / 2, around.x, right - width, room.x, room.x + room.width - width];
  const ys = [middleY - height / 2, around.y - 8, bottom - height, around.y - height - GAP, bottom + GAP, room.y, room.y + room.height - height];

  let best: (Place & { cost: number }) | undefined;
  xs.forEach((wantedX, column) =>
    ys.forEach((wantedY, row) => {
      const x = clamp(wantedX, room.x, Math.max(room.x, room.x + room.width - width));
      const y = clamp(wantedY, room.y, Math.max(room.y, room.y + room.height - height));
      const card = { x, y, width, height };
      const spot = column * ys.length + row;
      let cost = Math.hypot(x + width / 2 - middleX, y + height / 2 - middleY) / 12 + OWN * hidden(card, around) - (spot === last?.spot ? STAY : 0);
      for (const thing of obstacles) cost += thing.weight * hidden(card, thing);
      if (!best || cost < best.cost) best = { x, y, spot, cost };
    })
  );
  const { x, y, spot } = best!;
  return { x: Math.round(x), y: Math.round(y), spot };
}

/**
 * The line from the card to what it belongs to, with a bend like a wire.
 * @returns SVG path data, or nothing when they touch or are far apart
 */
export function joiningLine(card: Box, around: Box): string | undefined {
  const fromX = clamp(around.x + around.width / 2, card.x, card.x + card.width);
  const fromY = clamp(around.y + around.height * 0.12, card.y + GAP, Math.max(card.y + GAP, card.y + card.height - GAP));
  const toX = clamp(fromX, around.x, around.x + around.width);
  const toY = clamp(fromY, around.y, around.y + around.height);
  const [x, y] = [toX - fromX, toY - fromY];
  const long = Math.hypot(x, y);
  if (long < 6 || long > 200) return undefined;
  const bend = Math.min(Math.abs(x), Math.abs(y));
  return `M${fromX} ${fromY}L${toX - Math.sign(x) * bend} ${toY - Math.sign(y) * bend}L${toX} ${toY}`;
}

/** The line to whichever of these is nearest: the part, or its name in front of it. */
export function shortestLine(card: Box, targets: readonly Box[]): string | undefined {
  const gap = (box: Box): number =>
    Math.hypot(Math.max(0, box.x - card.x - card.width, card.x - box.x - box.width), Math.max(0, box.y - card.y - card.height, card.y - box.y - box.height));
  const [nearest] = [...targets].sort((a, b) => gap(a) - gap(b));
  return nearest && joiningLine(card, nearest);
}

/** The smallest box around all of these. */
export function boxOfAll(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
}

const middle = ({ x, y, width, height }: Box): [number, number] => [x + width / 2, y + height / 2];

/** The least move that brings a stretch into the free one. */
const shiftInto = (from: number, size: number, freeFrom: number, freeSize: number): number =>
  clamp(0, freeFrom - from, freeFrom + freeSize - from - size);

/**
 * Move the view as little as possible, so that the selection and what is wired to it stand in the free
 * part of the canvas. Neighbours that are too far away for that are left out, the farthest first. Other
 * parts come into view too where that costs nothing.
 * @param own - The selection, in units of the circuit
 * @param neighbours - What is wired to it
 * @param others - All other parts
 * @param free - The part of the canvas that nothing covers, on the screen
 * @param view - The view now
 * @returns The view to go to
 */
export function viewBeside(own: Box, neighbours: readonly Box[], others: readonly Box[], free: Box, view: { x: number; y: number; zoom: number }): { x: number; y: number; zoom: number } {
  const fitting = (box: Box): number => Math.min(view.zoom, free.width / box.width, free.height / box.height);
  const smallest = Math.min(view.zoom, LEAST_ZOOM);
  const [ownX, ownY] = middle(own);
  const far = (box: Box): number => Math.hypot(middle(box)[0] - ownX, middle(box)[1] - ownY);
  let shown = own;
  const add = (boxes: readonly Box[], least: number): void => {
    for (const box of [...boxes].sort((a, b) => far(a) - far(b))) {
      const more = boxOfAll([shown, box]);
      if (fitting(more) < least) return;
      shown = more;
    }
  };
  add(neighbours, smallest);
  const zoom = Math.max(smallest, fitting(shown));
  add(others, zoom);
  // A smaller zoom shrinks towards the selection, not towards the corner.
  const x = view.x + ownX * (view.zoom - zoom);
  const y = view.y + ownY * (view.zoom - zoom);
  return {
    x: x + shiftInto(shown.x * zoom + x, shown.width * zoom, free.x, free.width),
    y: y + shiftInto(shown.y * zoom + y, shown.height * zoom, free.y, free.height),
    zoom,
  };
}
