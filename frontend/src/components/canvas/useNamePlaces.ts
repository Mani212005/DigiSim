/**
 * @file useNamePlaces.ts
 * @description Keeps the names on the canvas clear of the wires, once a part was put down.
 */

import { useEffect, useState } from 'react';
import { useNodesInitialized, useStore } from 'reactflow';
import { wireCorners } from '../../logic/wiring/routeWire';
import type { DigiEdge, DigiNode } from '../../types';
import { namePlaces } from './namePlaces';
import type { NamePlace, Rect } from './namePlaces';

const NONE: ReadonlyMap<string, NamePlace> = new Map();

const isSame = (a: ReadonlyMap<string, NamePlace>, b: ReadonlyMap<string, NamePlace>): boolean =>
  a.size === b.size && Array.from(a).every(([id, place]) => b.get(id) === place);

/** The straight runs of the wires as they are drawn. */
const drawnRuns = (canvas: Element): Rect[] =>
  Array.from(canvas.querySelectorAll('.react-flow__edge-path')).flatMap((path) => {
    const corners = wireCorners(path.getAttribute('d') ?? '');
    return corners.slice(1).map((end, nth) => {
      const start = corners[nth];
      return { left: Math.min(start.x, end.x), right: Math.max(start.x, end.x), top: Math.min(start.y, end.y), bottom: Math.max(start.y, end.y) };
    });
  });

/**
 * Where the names stand.
 * @param nodes - Parts on the canvas
 * @param edges - Wires between them
 * @returns The names that had to move, by id of the part
 */
export function useNamePlaces(nodes: DigiNode[], edges: DigiEdge[]): ReadonlyMap<string, NamePlace> {
  const [places, setPlaces] = useState(NONE);
  const canvas = useStore(({ domNode }) => domNode);
  const isMeasured = useNodesInitialized();
  const isMoving = nodes.some(({ dragging }) => dragging);
  // Everything that matters for this, as one text. A level that changes does not.
  const drawing = isMoving
    ? ''
    : JSON.stringify([nodes.map(({ id, position: { x, y }, width, data }) => [id, x, y, width, data.label]), edges.map(({ source, sourceHandle, target, targetHandle }) => [source, sourceHandle, target, targetHandle])]);

  useEffect(() => {
    if (!canvas || !isMeasured || drawing === '') return undefined;
    // The wires are drawn after the parts were measured.
    const frame = requestAnimationFrame(() => {
      const next = namePlaces(nodes, drawnRuns(canvas));
      setPlaces((last) => (isSame(last, next) ? last : next));
    });
    return () => cancelAnimationFrame(frame);
    // `drawing` holds what matters of the parts and wires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, isMeasured, drawing]);
  return places;
}
