/**
 * @file freeSpot.ts
 * @description Finds room for a part that was added without saying where: as near to the middle of the
 * view as it goes, on no other part and on no wire.
 */

import type { ReactFlowInstance } from 'reactflow';
import type { DigiNode } from '../../types';
import type { Point } from '../../logic/wiring/editWires';
import { wireCorners } from '../../logic/wiring/routeWire';

export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Room for a usual part. */
const PART = { width: 92, height: 80 };
/** Its name and value stand outside of it. */
const AROUND = 28;
const STEP = 24;

const isApart = (a: Area, b: Area): boolean => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

/**
 * Where a part fits.
 * @param view - What is in sight
 * @param taken - What is there already
 * @returns The upper left corner of the part
 */
export function freeSpot(view: Area, taken: Area[]): Point {
  const middle = { x: (view.left + view.right - PART.width) / 2, y: (view.top + view.bottom - PART.height) / 2 };
  const [columns, rows] = [view.right - view.left, view.bottom - view.top].map((length) => Math.max(0, Math.floor(length / 2 / STEP)));
  const spots: Point[] = [];
  for (let column = -columns; column <= columns; column++) {
    for (let row = -rows; row <= rows; row++) spots.push({ x: middle.x + column * STEP, y: middle.y + row * STEP });
  }
  const distance = ({ x, y }: Point): number => Math.hypot(x - middle.x, y - middle.y);
  const areaAt = ({ x, y }: Point): Area => ({ left: x - AROUND, top: y - AROUND, right: x + PART.width + AROUND, bottom: y + PART.height + AROUND });
  const fits = (area: Area): boolean =>
    area.left >= view.left && area.right <= view.right && area.top >= view.top && area.bottom <= view.bottom && taken.every((other) => isApart(area, other));
  return spots.sort((a, b) => distance(a) - distance(b)).find((spot) => fits(areaAt(spot))) ?? middle;
}

/** The same for the canvas as it is now, clear of the header words and the command bar. */
export function freeSpotOn(canvas: HTMLElement | null, flow: ReactFlowInstance | null, nodes: DigiNode[]): Point {
  if (!canvas || !flow) return { x: 0, y: 0 };
  const { left, top, right, bottom } = canvas.getBoundingClientRect();
  const start = flow.screenToFlowPosition({ x: left + 16, y: top + 40 });
  const end = flow.screenToFlowPosition({ x: right - 16, y: bottom - 96 });
  const parts = nodes.map(({ position: { x, y }, width, height }): Area => ({ left: x, top: y, right: x + (width ?? PART.width), bottom: y + (height ?? PART.height) }));
  const wires = Array.from(canvas.querySelectorAll('.react-flow__edge-path')).flatMap((path) => {
    const corners = wireCorners(path.getAttribute('d') ?? '');
    return corners.slice(1).map((to, nth): Area => ({
      left: Math.min(corners[nth].x, to.x),
      top: Math.min(corners[nth].y, to.y),
      right: Math.max(corners[nth].x, to.x),
      bottom: Math.max(corners[nth].y, to.y),
    }));
  });
  return freeSpot({ left: start.x, top: start.y, right: end.x, bottom: end.y }, [...parts, ...wires]);
}
