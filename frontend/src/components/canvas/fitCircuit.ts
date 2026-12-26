/**
 * @file fitCircuit.ts
 * @description Brings the whole circuit into view with its names and values, in the part of the
 * canvas that nothing covers. Fits again when the canvas changes size, unless the user moved it.
 */

import { useCallback, useEffect, useRef } from 'react';
import { getViewportForBounds, useNodesInitialized } from 'reactflow';
import type { ReactFlowInstance, Rect, Viewport } from 'reactflow';

/** Room for the command bar, the zoom buttons and the status words. */
const BELOW = 150;
/** The command bar alone. */
const BAR = 96;
/** Room for the status words where there is no space beside the bar. */
const ABOVE_NARROW = 90;
const NARROW = 1180;

const MIN_ZOOM = 0.02;
/** A few parts are not blown up to fill the window. */
const MAX_ZOOM = 1.5;
const MARGIN = 0.08;

/** Everything of the circuit that takes space: the parts, the words that hang out of them, and wires that go around. */
const DRAWN = '.react-flow__node, .react-flow__node .part__words, .react-flow__edge-path';

/** The smallest box around all of these, or undefined when none has a size. */
export function boxAround(rects: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>[]): Rect | undefined {
  const drawn = rects.filter(({ left, top, right, bottom }) => right > left && bottom > top);
  if (drawn.length === 0) return undefined;
  const x = Math.min(...drawn.map(({ left }) => left));
  const y = Math.min(...drawn.map(({ top }) => top));
  return {
    x,
    y,
    width: Math.max(...drawn.map(({ right }) => right)) - x,
    height: Math.max(...drawn.map(({ bottom }) => bottom)) - y,
  };
}

/**
 * Where the canvas must go to show this box.
 * @param box - What to show, in units of the circuit
 * @param size - Size of the canvas on the screen, and how much of its foot is covered
 * @returns The position and zoom, or undefined when there is no room at all
 */
export function viewOf(box: Rect, { width, height, below = BELOW }: { width: number; height: number; below?: number }): Viewport | undefined {
  const above = width < NARROW ? ABOVE_NARROW : 0;
  const free = height - above - below;
  if (width <= 0 || free <= 0) return undefined;
  const { x, y, zoom } = getViewportForBounds(box, width, free, MIN_ZOOM, MAX_ZOOM, MARGIN);
  return { x, y: y + above, zoom };
}

/** Whether a part stands in the open: inside the canvas, above the command bar and not under a sheet. */
export function isInView(canvas: HTMLElement | null, id: string): boolean {
  const part = canvas?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`)?.getBoundingClientRect();
  if (!canvas || !part) return false;
  const screen = canvas.getBoundingClientRect();
  if (part.left < screen.left || part.top < screen.top || part.right > screen.right || part.bottom > screen.bottom - BAR) return false;
  const sheet = canvas.querySelector('.sheet')?.getBoundingClientRect();
  return !sheet || part.right < sheet.left || part.left > sheet.right || part.bottom < sheet.top || part.top > sheet.bottom;
}

/** Measure what is drawn now and find the view that shows all of it. */
function fittedView(flow: ReactFlowInstance, canvas: HTMLElement): Viewport | undefined {
  const screen = canvas.getBoundingClientRect();
  const { x, y, zoom } = flow.getViewport();
  const box = boxAround(Array.from(canvas.querySelectorAll(DRAWN), (part) => part.getBoundingClientRect()));
  if (!box) return undefined;
  const circuit = { x: (box.x - screen.left - x) / zoom, y: (box.y - screen.top - y) / zoom, width: box.width / zoom, height: box.height / zoom };
  // On a phone the welcome card covers the foot of the canvas.
  const card = canvas.querySelector('.welcome')?.getBoundingClientRect();
  const isAcross = card && card.width > screen.width / 2;
  return viewOf(circuit, { width: screen.width, height: screen.height, below: isAcross ? screen.bottom - card.top + 8 : undefined });
}

const isSame = (one: Viewport, two: Viewport | undefined): boolean =>
  two !== undefined && Math.abs(one.x - two.x) < 1 && Math.abs(one.y - two.y) < 1 && Math.abs(one.zoom - two.zoom) < 0.001;

/**
 * Fitting for one canvas.
 * @param flow - The canvas, once it is ready
 * @param canvas - Its element on the page
 * @param isOff - True to leave the view alone at the start
 * @returns Fit now, and fit once what was just placed has been drawn
 */
export function useFitCircuit(
  flow: ReactFlowInstance | null,
  canvas: React.RefObject<HTMLElement | null>,
  isOff: boolean
): { fitNow: () => void; fitWhenDrawn: () => void } {
  const flowNow = useRef(flow);
  flowNow.current = flow;
  const fitted = useRef<Viewport>(undefined);

  const fitNow = useCallback(() => {
    const view = flowNow.current && canvas.current && fittedView(flowNow.current, canvas.current);
    if (!view) return;
    fitted.current = view;
    flowNow.current?.setViewport(view);
  }, [canvas]);
  const fitWhenDrawn = useCallback(() => {
    setTimeout(fitNow, 60);
  }, [fitNow]);

  // The first circuit is fitted as soon as its size is known.
  const isMeasured = useNodesInitialized();
  const isStarted = useRef(isOff);
  useEffect(() => {
    if (!isMeasured || !flow || isStarted.current) return;
    isStarted.current = true;
    fitNow();
    // The wires are drawn only after the parts were measured, and may reach further.
    fitWhenDrawn();
  }, [isMeasured, flow, fitNow, fitWhenDrawn]);

  // A turned phone or a panel that opens: fit again, but never take back a zoom of the user.
  useEffect(() => {
    if (!canvas.current) return undefined;
    const observer = new ResizeObserver(() => {
      if (flowNow.current && isSame(flowNow.current.getViewport(), fitted.current)) fitNow();
    });
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, [canvas, fitNow]);

  return { fitNow, fitWhenDrawn };
}
