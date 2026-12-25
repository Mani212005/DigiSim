/**
 * @file fitCircuit.ts
 * @description Brings the whole circuit into view, in the part of the canvas that nothing covers.
 */

import { getNodesBounds, getViewportForBounds } from 'reactflow';
import type { ReactFlowInstance } from 'reactflow';

/** Room for the command bar, the zoom buttons and the status words. */
const BELOW = 150;
/** Room for the status words where there is no space beside the bar. */
const ABOVE_NARROW = 90;
const NARROW = 1180;

const MIN_ZOOM = 0.02;
/** A few parts are not blown up to fill the window. */
const MAX_ZOOM = 1.5;
const MARGIN = 0.1;

/**
 * Move and zoom the canvas so that every part shows.
 * @param flow - The canvas
 * @param size - Size of the canvas on the screen
 */
export function fitCircuit(flow: ReactFlowInstance, { width, height }: { width: number; height: number }): void {
  const nodes = flow.getNodes();
  const above = width < NARROW ? ABOVE_NARROW : 0;
  const free = height - above - BELOW;
  if (nodes.length === 0 || width <= 0 || free <= 0) return;
  const { x, y, zoom } = getViewportForBounds(getNodesBounds(nodes), width, free, MIN_ZOOM, MAX_ZOOM, MARGIN);
  flow.setViewport({ x, y: y + above, zoom });
}
