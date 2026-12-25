/**
 * @file routeWire.ts
 * @description The shape of a drawn wire: straight runs with rounded corners. An end on a terminal
 * leaves in the direction the terminal faces. An end on a junction, or under the pointer, is free
 * and leaves towards the other end, so wires meet a junction from the side they come from.
 */

import { Position, getSmoothStepPath } from 'reactflow';
import type { Point } from './editWires';

/** One end of a wire. Without a side it is free. */
export interface RouteEnd extends Point {
  side?: Position;
}

const RADIUS = 10;
/** Straight run in front of a terminal when the wire has to come round to it. */
const STUB = 20;
/** Ends this close to level are drawn as one straight wire. */
const LEVEL = 1;

const isSideways = (side: Position): boolean => side === Position.Left || side === Position.Right;

/**
 * Corners of a wire from a free end to a terminal.
 * @param free - The free end
 * @param pin - The terminal end
 * @returns Points from the free end to the terminal
 */
function cornersFromFree(free: Point, pin: RouteEnd & { side: Position }): Point[] {
  // Work as if the terminal faced left, by swapping or mirroring the axes.
  const sideways = isSideways(pin.side);
  const mirror = pin.side === Position.Right || pin.side === Position.Bottom ? -1 : 1;
  const turn = (p: Point): Point => (sideways ? { x: p.x * mirror, y: p.y } : { x: p.y * mirror, y: p.x });
  // Adding 0 turns the -0 of a mirrored zero into 0.
  const back = (p: Point): Point => (sideways ? { x: p.x * mirror + 0, y: p.y } : { x: p.y, y: p.x * mirror + 0 });
  const a = turn(free);
  const b = turn(pin);
  let corners: Point[];
  if (a.x <= b.x) {
    corners = Math.abs(a.y - b.y) <= LEVEL ? [a, b] : [a, { x: a.x, y: b.y }, b];
  } else {
    // The free end is behind the terminal: go round to its front.
    const stub = b.x - STUB;
    const middle = Math.abs(a.y - b.y) < 2 * STUB ? b.y + 2 * STUB * (a.y < b.y ? -1 : 1) : (a.y + b.y) / 2;
    corners = [a, { x: a.x, y: middle }, { x: stub, y: middle }, { x: stub, y: b.y }, b];
  }
  return corners.map(back);
}

/**
 * Draw straight runs through some corners, rounding each corner.
 * @param corners - Points to pass, first to last
 * @returns SVG path data
 */
function roundedPath(corners: Point[]): string {
  const towards = (from: Point, to: Point, by: number): Point => {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    return { x: from.x + ((to.x - from.x) * by) / length, y: from.y + ((to.y - from.y) * by) / length };
  };
  const at = ({ x, y }: Point): string => `${x},${y}`;
  const bends = corners.slice(1, -1).map((corner, i) => {
    const [before, after] = [corners[i], corners[i + 2]];
    const room = Math.min(...[before, after].map((p) => Math.hypot(p.x - corner.x, p.y - corner.y))) / 2;
    const radius = Math.min(RADIUS, room);
    return `L ${at(towards(corner, before, radius))} Q ${at(corner)} ${at(towards(corner, after, radius))}`;
  });
  return [`M ${at(corners[0])}`, ...bends, `L ${at(corners[corners.length - 1])}`].join(' ');
}

/**
 * Route a wire.
 * @param from - Start of the wire
 * @param to - End of the wire
 * @returns SVG path data
 */
export function routeWire(from: RouteEnd, to: RouteEnd): string {
  if (from.side && to.side) {
    return getSmoothStepPath({
      sourceX: from.x,
      sourceY: from.y,
      sourcePosition: from.side,
      targetX: to.x,
      targetY: to.y,
      targetPosition: to.side,
      borderRadius: RADIUS,
    })[0];
  }
  if (to.side) return roundedPath(cornersFromFree(from, { ...to, side: to.side }));
  if (from.side) return roundedPath(cornersFromFree(to, { ...from, side: from.side }).reverse());
  const isLevel = Math.abs(from.x - to.x) <= LEVEL || Math.abs(from.y - to.y) <= LEVEL;
  return roundedPath(isLevel ? [from, to] : [from, { x: to.x, y: from.y }, to]);
}

/**
 * Read a wire's corners back from its path, without the rounding.
 * @param path - SVG path data from routeWire
 * @returns Points where the straight runs meet
 */
export function wireCorners(path: string): Point[] {
  const commands = path.match(/[MLQ][^MLQ]*/g) ?? [];
  // A bend's control point is the corner; the straight run before it ends short of it.
  const points = commands.flatMap((command, i) => {
    const [x, y] = (command.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
    const isShortened = command[0] === 'L' && commands[i + 1]?.[0] === 'Q';
    return isShortened ? [] : [{ x, y }];
  });
  /** Whether a point only lies on the straight run between its neighbours. */
  const isOnTheWay = (before: Point, p: Point, after: Point): boolean =>
    (p.x - before.x) * (after.y - p.y) === (p.y - before.y) * (after.x - p.x);
  return points.filter((p, i) => i === 0 || i === points.length - 1 || !isOnTheWay(points[i - 1], p, points[i + 1]));
}

/** A wire near a point. */
export interface NearWire extends Point {
  edgeId: string;
  /** Which end of the wire the point is at, if it is at one. */
  end?: 'source' | 'target';
}

/** A point this close to a wire's end means the terminal there. */
const AT_END = 10;
/** A new wire that would step by less than this is drawn straight instead. */
const SNAP = 12;

/**
 * Find the wire under a point.
 * @param wires - Corners of every candidate wire
 * @param point - Where the pointer is
 * @param reach - How far away a wire may be
 * @param start - Where the new wire starts, to line up with if possible
 * @returns The nearest wire and the point on it, or null
 */
export function nearestWire(wires: { edgeId: string; corners: Point[] }[], point: Point, reach: number, start?: Point): NearWire | null {
  let best: { edgeId: string; at: Point; distance: number; a: Point; b: Point; corners: Point[] } | null = null;
  for (const { edgeId, corners } of wires) {
    for (let i = 1; i < corners.length; i++) {
      const [a, b] = [corners[i - 1], corners[i]];
      const span = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const share = span === 0 ? 0 : ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / span;
      const t = Math.min(1, Math.max(0, share));
      const at = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      const distance = Math.hypot(point.x - at.x, point.y - at.y);
      if (distance <= reach && distance < (best?.distance ?? Infinity)) best = { edgeId, at, distance, a, b, corners };
    }
  }
  if (!best) return null;

  const { edgeId, at, a, b, corners } = best;
  const isWithin = (value: number, p: number, q: number): boolean => value >= Math.min(p, q) && value <= Math.max(p, q);
  if (start && a.x === b.x && Math.abs(start.y - at.y) <= SNAP && isWithin(start.y, a.y, b.y)) at.y = start.y;
  if (start && a.y === b.y && Math.abs(start.x - at.x) <= SNAP && isWithin(start.x, a.x, b.x)) at.x = start.x;
  const isAt = (p: Point): boolean => Math.hypot(p.x - at.x, p.y - at.y) <= AT_END;
  const end = isAt(corners[0]) ? 'source' : isAt(corners[corners.length - 1]) ? 'target' : undefined;
  return { edgeId, ...at, ...(end && { end }) };
}
