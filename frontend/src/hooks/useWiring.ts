/**
 * @file useWiring.ts
 * @description Drawing wires with the pointer. A wire can start at a terminal or at any point of a
 * wire, and can end at either. While it is drawn, this reports its route and the wire or terminal it
 * would join, so the canvas can show both.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { Position } from 'reactflow';
import type { Connection, OnConnectStartParams, ReactFlowInstance } from 'reactflow';
import { newId } from '../logic/circuitIds';
import { canConnect, connect } from '../logic/wiring/editWires';
import type { Attachment, Point } from '../logic/wiring/editWires';
import { pinsOf } from '../logic/wiring/nets';
import { terminalOf } from '../logic/wiring/pins';
import type { Pin } from '../logic/wiring/pins';
import { nearestWire, wireCorners } from '../logic/wiring/routeWire';
import type { RouteEnd } from '../logic/wiring/routeWire';
import type { ProjectState } from '../types';

/** How close to a terminal the pointer has to be, in canvas units. ReactFlow uses the same. */
const TERMINAL_REACH = 20;
/** How close to a wire, in screen pixels: generous for a finger. */
const WIRE_REACH = { mouse: 14, touch: 24 };
/** Movement that turns a press on a wire into drawing, in screen pixels. */
const DRAG_START = 4;

/** The wire being drawn. */
export interface WireGuide {
  from: RouteEnd;
  to: RouteEnd;
  /** Wire that the new one would join. */
  edgeId?: string;
}

/** A terminal on screen, in canvas units. */
type Terminal = Pin & RouteEnd;

/** Everything a wire can join, measured once when drawing starts. */
interface Targets {
  terminals: Terminal[];
  wires: { edgeId: string; corners: Point[] }[];
}

interface Drawing extends Targets {
  /** Where the pointer went down. */
  pressed: Attachment & RouteEnd;
  /** Where the wire starts, which may be a little along the wire from there. */
  from: Attachment & RouteEnd;
  to?: Attachment & RouteEnd;
  reach: number;
}

interface WiringOptions {
  canvas: RefObject<HTMLElement | null>;
  flow: ReactFlowInstance | null;
  circuit: MutableRefObject<ProjectState>;
  /** False while the canvas may only be looked at. */
  enabled: boolean;
  /** Replace the circuit with an edited one, as one undo step. */
  onEdit: (circuit: ProjectState) => void;
}

const isDot = (handle: string | null): boolean => terminalOf(handle) === 'dot';

/** Pointer position of a mouse, pointer or touch event. */
const pointOf = (event: MouseEvent | TouchEvent): Point => {
  const { clientX, clientY } = 'changedTouches' in event ? event.changedTouches[0] : event;
  return { x: clientX, y: clientY };
};

/**
 * Check whether any straight segment of a wire intersects an axis-aligned bounding box.
 * @param corners - Wire corner points in flow coordinates
 * @param bounds - Visible viewport bounds with margin
 * @returns True when the wire crosses or lies inside the bounds
 */
function wireIntersectsBounds(
  corners: Point[],
  bounds: { minX: number; maxX: number; minY: number; maxY: number }
): boolean {
  if (corners.length === 0) return false;
  if (corners.length === 1) {
    const p = corners[0];
    return p.x >= bounds.minX && p.x <= bounds.maxX && p.y >= bounds.minY && p.y <= bounds.maxY;
  }
  for (let i = 1; i < corners.length; i++) {
    const a = corners[i - 1];
    const b = corners[i];
    if (
      Math.max(a.x, b.x) >= bounds.minX &&
      Math.min(a.x, b.x) <= bounds.maxX &&
      Math.max(a.y, b.y) >= bounds.minY &&
      Math.min(a.y, b.y) <= bounds.maxY
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Wire drawing for the canvas.
 * @param options - The canvas and how to change its circuit
 * @returns Handlers for ReactFlow and the canvas, and the wire being drawn
 */
export function useWiring({ canvas, flow, circuit, enabled, onEdit }: WiringOptions) {
  const drawing = useRef<Drawing | null>(null);
  const [guide, setGuide] = useState<WireGuide | null>(null);
  const cancelPress = useRef<(() => void) | null>(null);
  const guideRaf = useRef<number | null>(null);
  const pendingGuide = useRef<WireGuide | null>(null);

  /** Schedule a wire-guide visual update at most once per animation frame. */
  const scheduleGuide = useCallback((next: WireGuide) => {
    pendingGuide.current = next;
    if (guideRaf.current !== null) return;
    guideRaf.current = requestAnimationFrame(() => {
      guideRaf.current = null;
      if (pendingGuide.current) setGuide(pendingGuide.current);
    });
  }, []);

  /** Measure the terminals and wires on screen (skipping off-screen handles on large canvases). */
  const measure = useCallback((): Targets => {
    const root = canvas.current;
    if (!root || !flow) return { terminals: [], wires: [] };

    // When the canvas has a real layout box, skip DOM measurements for nodes far outside the viewport.
    const paneRect = root.getBoundingClientRect();
    let viewBounds: { minX: number; maxX: number; minY: number; maxY: number } | null = null;
    let visibleNodeIds: Set<string> | null = null;
    if (paneRect.width > 0 && paneRect.height > 0 && circuit.current.nodes.length > 60) {
      const topLeft = flow.screenToFlowPosition({ x: paneRect.left, y: paneRect.top });
      const bottomRight = flow.screenToFlowPosition({ x: paneRect.right, y: paneRect.bottom });
      const margin = 450;
      viewBounds = {
        minX: Math.min(topLeft.x, bottomRight.x) - margin,
        maxX: Math.max(topLeft.x, bottomRight.x) + margin,
        minY: Math.min(topLeft.y, bottomRight.y) - margin,
        maxY: Math.max(topLeft.y, bottomRight.y) + margin,
      };
      visibleNodeIds = new Set<string>();
      for (const node of circuit.current.nodes) {
        const { x, y } = node.position;
        if (x >= viewBounds.minX && x <= viewBounds.maxX && y >= viewBounds.minY && y <= viewBounds.maxY) {
          visibleNodeIds.add(node.id);
        }
      }
    }

    const terminals: Terminal[] = [];
    root.querySelectorAll<HTMLElement>('.react-flow__handle').forEach((element) => {
      const nodeId = element.getAttribute('data-nodeid') ?? '';
      if (visibleNodeIds && !visibleNodeIds.has(nodeId)) return;
      const { left, top, width, height } = element.getBoundingClientRect();
      const handle = element.getAttribute('data-handleid');
      terminals.push({
        nodeId,
        handle,
        type: element.classList.contains('source') ? 'source' : 'target',
        ...flow.screenToFlowPosition({ x: left + width / 2, y: top + height / 2 }),
        side: isDot(handle) ? undefined : (element.getAttribute('data-handlepos') as Position),
      });
    });

    const wires: { edgeId: string; corners: Point[] }[] = [];
    root.querySelectorAll('.react-flow__edge').forEach((element) => {
      // ReactFlow names a wire only in its test id.
      const edgeId = element.getAttribute('data-testid')?.replace(/^rf__edge-/, '');
      if (!edgeId) return;
      const path = element.querySelector('.react-flow__edge-path')?.getAttribute('d');
      if (!path) return;
      const corners = wireCorners(path);
      // Test the wire geometry itself against the viewport so long wires whose two
      // ends are off screen remain joinable.
      if (viewBounds && !wireIntersectsBounds(corners, viewBounds)) return;
      wires.push({ edgeId, corners });
    });
    return { terminals, wires };
  }, [canvas, flow, circuit]);

  /** Where on a wire the pointer is, or the terminal when it is at the wire's end. */
  const attachToWire = useCallback(
    ({ wires, terminals }: Targets, at: Point, reach: number, start?: Point): (Attachment & RouteEnd) | null => {
      const near = nearestWire(wires, at, reach, start);
      if (!near) return null;
      const edge = circuit.current.edges.find(({ id }) => id === near.edgeId);
      if (!edge) return null;
      if (near.end) {
        const pin = pinsOf(edge)[near.end === 'source' ? 0 : 1];
        return terminals.find((t) => t.nodeId === pin.nodeId && t.handle === pin.handle && t.type === pin.type) ?? null;
      }
      return { edgeId: near.edgeId, x: near.x, y: near.y };
    },
    [circuit]
  );

  const begin = useCallback((next: Drawing) => {
    drawing.current = next;
  }, []);

  /** Follow the pointer and look for something to join. */
  const follow = useCallback(
    (screen: Point) => {
      const current = drawing.current;
      if (!current || !flow) return;
      const at = flow.screenToFlowPosition(screen);
      const { from, terminals } = current;
      const isStart = (t: Terminal): boolean =>
        !('edgeId' in from) && t.nodeId === from.nodeId && terminalOf(t.handle) === terminalOf(from.handle);
      const wanted: Pin['type'] = 'edgeId' in from || from.type === 'source' ? 'target' : 'source';
      const distance = (t: Terminal): number => Math.hypot(t.x - at.x, t.y - at.y) - (t.type === wanted ? 0.01 : 0);
      const terminal = terminals
        .filter((t) => !isStart(t) && distance(t) <= TERMINAL_REACH)
        .sort((a, b) => distance(a) - distance(b))[0];
      const wires = 'edgeId' in from ? current.wires.filter(({ edgeId }) => edgeId !== from.edgeId) : current.wires;
      const wire = attachToWire({ terminals, wires }, at, current.reach / flow.getZoom(), from);
      // The pointer means the nearer one, and rather the terminal when it is close.
      const isOnWire = wire && terminal && Math.hypot(wire.x - at.x, wire.y - at.y) < distance(terminal) - TERMINAL_REACH / 2;
      const target = (isOnWire ? wire : terminal) ?? wire;
      // Only what can really be joined is offered.
      const joins = target && canConnect(circuit.current, from, target);
      current.to = joins ? target : undefined;
      // A wire that starts on another starts level with the terminal it goes to, if that is close.
      const start = 'edgeId' in current.pressed && current.to && !('edgeId' in current.to) ? current.to : undefined;
      current.from = (start && attachToWire(current, current.pressed, 1, start)) ?? current.pressed;
      scheduleGuide({ from: current.from, to: current.to ?? at, ...(current.to && 'edgeId' in current.to && { edgeId: current.to.edgeId }) });
    },
    [flow, circuit, attachToWire, scheduleGuide]
  );

  /** Stop drawing, joining the wire to what it was over. */
  const finish = useCallback(
    (join: boolean) => {
      const current = drawing.current;
      drawing.current = null;
      if (guideRaf.current !== null) {
        cancelAnimationFrame(guideRaf.current);
        guideRaf.current = null;
      }
      pendingGuide.current = null;
      setGuide(null);
      if (!join || !current?.to) return;
      const edited = connect(circuit.current, current.from, current.to, newId);
      if (edited) onEdit(edited);
    },
    [circuit, onEdit]
  );

  /** A wire pulled out of a terminal: ReactFlow follows the pointer, this only looks along. */
  const isPulling = useRef(false);
  const onConnectStart = useCallback(
    (event: unknown, { nodeId, handleId, handleType }: OnConnectStartParams) => {
      const targets = measure();
      const from = targets.terminals.find((t) => t.nodeId === nodeId && t.handle === handleId && t.type === handleType);
      if (!from) return;
      isPulling.current = true;
      const isTouch = (event as { type?: string }).type === 'touchstart';
      begin({ ...targets, pressed: from, from, reach: isTouch ? WIRE_REACH.touch : WIRE_REACH.mouse });
    },
    [measure, begin]
  );
  useEffect(() => {
    const onMove = (event: MouseEvent | TouchEvent): void => {
      if (isPulling.current) follow(pointOf(event));
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('touchmove', onMove);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('touchmove', onMove);
    };
  }, [follow]);
  const onConnectEnd = useCallback(() => {
    isPulling.current = false;
    finish(true);
  }, [finish]);

  /** Two terminals clicked one after the other. A pulled wire is handled by onConnectEnd. */
  const onConnect = useCallback(
    ({ source, sourceHandle, target, targetHandle }: Connection) => {
      if (isPulling.current || !source || !target) return;
      const end = (nodeId: string, handle: string | null, type: Pin['type']): Attachment =>
        measure().terminals.find((t) => t.nodeId === nodeId && t.handle === handle) ?? { nodeId, handle, type, x: 0, y: 0 };
      const edited = connect(circuit.current, end(source, sourceHandle, 'source'), end(target, targetHandle, 'target'), newId);
      if (edited) onEdit(edited);
    },
    [measure, circuit, onEdit]
  );

  /** A press on a wire. It stays a click, which selects the wire, until the pointer moves. */
  const onPointerDown = useCallback(
    (event: ReactPointerEvent) => {
      const isWire = (event.target as Element).closest?.('.react-flow__edge');
      if (!enabled || !flow || !isWire || event.button !== 0 || !event.isPrimary) return;
      const { pointerId } = event;
      const pressed = { x: event.clientX, y: event.clientY };
      const reach = event.pointerType === 'touch' ? WIRE_REACH.touch : WIRE_REACH.mouse;
      let isDrawing = false;

      const onMove = (move: PointerEvent): void => {
        if (move.pointerId !== pointerId) return;
        if (!isDrawing) {
          if (Math.hypot(move.clientX - pressed.x, move.clientY - pressed.y) < DRAG_START) return;
          const targets = measure();
          const from = attachToWire(targets, flow.screenToFlowPosition(pressed), reach / flow.getZoom());
          if (!from) return stop(false);
          begin({ ...targets, pressed: from, from, reach });
          isDrawing = true;
        }
        follow({ x: move.clientX, y: move.clientY });
      };
      const onUp = (up: PointerEvent): void => {
        if (up.pointerId === pointerId) stop(up.type === 'pointerup');
      };
      const stop = (join: boolean): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        cancelPress.current = null;
        if (isDrawing) finish(join);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      cancelPress.current = () => stop(false);
    },
    [enabled, flow, measure, attachToWire, begin, follow, finish]
  );

  // Escape drops the wire that is being drawn.
  useEffect(() => {
    if (!guide) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      if (cancelPress.current) cancelPress.current();
      else finish(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [guide, finish]);
  useEffect(() => () => {
    cancelPress.current?.();
    if (guideRaf.current !== null) cancelAnimationFrame(guideRaf.current);
  }, []);

  return { guide, onPointerDown, connection: { onConnect, onConnectStart, onConnectEnd } };
}
