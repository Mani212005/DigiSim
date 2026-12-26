/**
 * @file partPlaces.ts
 * @description Where the parts of a circuit stand and where its wires run, for pictures of a circuit
 * outside of the canvas.
 */

import type { Position } from 'reactflow';
import type { DigiEdge, DigiNode } from '../../types';
import { terminalOf } from '../../logic/wiring/pins';
import { routeWire, wireCorners } from '../../logic/wiring/routeWire';
import type { RouteEnd } from '../../logic/wiring/routeWire';
import { CIRCUIT_ART } from '../../ui/parts/circuitArt';
import type { ArtPin } from '../../ui/parts/circuitArt';
import { INPUT_PINS, INPUT_SIZE, OUTPUT_PINS, OUTPUT_SIZE } from './IoNode';

export interface PlacedPart {
  node: DigiNode;
  x: number;
  y: number;
  width: number;
  height: number;
  pins: ArtPin[];
}

export interface Places {
  parts: PlacedPart[];
  wires: { id: string; path: string }[];
}

const UNKNOWN_SIZE = [92, 80] as const;

/** The size and the pins of a part. One without a drawing of its own has its size on the canvas and no known pins. */
function placed(node: DigiNode): PlacedPart {
  const { type = '', position } = node;
  const { size, pins } =
    type === 'input' ? { size: INPUT_SIZE, pins: INPUT_PINS }
    : type === 'output' ? { size: OUTPUT_SIZE, pins: OUTPUT_PINS }
    : CIRCUIT_ART[type] ?? { size: [node.width ?? UNKNOWN_SIZE[0], node.height ?? UNKNOWN_SIZE[1]], pins: [] };
  return { node, x: position.x, y: position.y, width: size[0], height: size[1], pins };
}

/** An end of a wire. Without a known pin it is the middle of the part. */
function endOf(part: PlacedPart, handle: string | null | undefined): RouteEnd {
  const pin = part.pins.find(({ terminal }) => terminal === terminalOf(handle));
  if (!pin) return { x: part.x + part.width / 2, y: part.y + part.height / 2 };
  return { x: part.x + pin.at[0], y: part.y + pin.at[1], side: pin.side as Position };
}

/**
 * Lay out a circuit.
 * @returns The parts, and for each wire its path
 */
export function placesOf(nodes: DigiNode[], edges: DigiEdge[]): Places {
  const parts = nodes.map(placed);
  const byId = new Map(parts.map((part) => [part.node.id, part]));
  const wires = edges.flatMap(({ id, source, sourceHandle, target, targetHandle }) => {
    const [from, to] = [byId.get(source), byId.get(target)];
    return from && to ? [{ id, path: routeWire(endOf(from, sourceHandle), endOf(to, targetHandle)) }] : [];
  });
  return { parts, wires };
}

/** The box around a circuit, with the wires that go round its parts. */
export function boxOf({ parts, wires }: Places): { left: number; top: number; width: number; height: number } {
  const corners = wires.flatMap(({ path }) => wireCorners(path));
  const xs = [...parts.flatMap(({ x, width }) => [x, x + width]), ...corners.map(({ x }) => x)];
  const ys = [...parts.flatMap(({ y, height }) => [y, y + height]), ...corners.map(({ y }) => y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}
