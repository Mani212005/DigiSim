/**
 * @file drawBoard.ts
 * @description Draws the circuit as parts on a board, seen from any side. The parts stand where they
 * stand on the canvas.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { electricalCircuit } from '../../logic/wiring/nets';
import { wireCorners } from '../../logic/wiring/routeWire';
import { BANDS, BOARD, CERAMIC, COPPER, DARK, DEEP, METAL, PAPER, SHADE } from '../../ui/parts/realColours';
import { boxOf, placesOf } from '../parts/partPlaces';
import type { Places } from '../parts/partPlaces';

export interface BoardLook {
  /** Turned around the middle, in radians. */
  turn: number;
  /** 0 from above, more from the front. */
  tilt: number;
  zoom: number;
}

export type BoardLayer = 'board' | 'tracks' | 'parts' | 'names';

export const FIRST_LOOK: BoardLook = { turn: -0.35, tilt: 0.75, zoom: 1 };

/** Board around the outermost parts. */
const MARGIN = 50;
const THICKNESS = 10;

type Spot = [x: number, y: number, z: number];
interface Seen {
  x: number;
  y: number;
  /** How far away it is. */
  depth: number;
  /** Pixels for one step on the canvas, at that distance. */
  scale: number;
}

/** Colour, height, and how much smaller than its place on the canvas a part is. */
function bodyOf(type = ''): { colour: string; height: number; inset: number } {
  if (type.endsWith('Gate') || type === 'subckt' || type === 'custom' || type === 'hardware') return { colour: DARK, height: 16, inset: 0.18 };
  if (type === 'nmos' || type === 'pmos') return { colour: DARK, height: 12, inset: 0.2 };
  if (type === 'led') return { colour: BANDS[2], height: 16, inset: 0.24 };
  if (type === 'input' || type === 'output') return { colour: METAL, height: 12, inset: 0.2 };
  if (type === 'ground' || type === 'vdd') return { colour: SHADE, height: 4, inset: 0.1 };
  return { colour: CERAMIC, height: 11, inset: 0.18 };
}

/** The view of one spot on the board, for a canvas of some size. */
function camera(places: Places, look: BoardLook, width: number, height: number): (spot: Spot) => Seen {
  const box = boxOf(places);
  const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  const reach = Math.hypot(box.width / 2 + MARGIN, box.height / 2 + MARGIN);
  const distance = reach * 4;
  const from = ({ turn, tilt, zoom }: BoardLook, fit: number) => ([x, y, z]: Spot): Seen => {
    const [dx, dy] = [x - middle.x, y - middle.y];
    const across = dx * Math.cos(turn) - dy * Math.sin(turn);
    const along = dx * Math.sin(turn) + dy * Math.cos(turn);
    const depth = -along * Math.sin(tilt) - z * Math.cos(tilt);
    const scale = (distance / (distance + depth)) * fit * zoom;
    return { x: width / 2 + across * scale, y: height / 2 + (along * Math.cos(tilt) - z * Math.sin(tilt)) * scale, depth, scale };
  };
  // The size is that of the first look, so that the board does not grow and shrink while it is turned.
  const corners = cornersOf(box.left - MARGIN, box.top - MARGIN, box.width + 2 * MARGIN, box.height + 2 * MARGIN).map(([x, y]) => from(FIRST_LOOK, 1)([x, y, 0]));
  const span = (axis: 'x' | 'y', size: number): number => (size * 0.92) / (2 * Math.max(...corners.map((corner) => Math.abs(corner[axis] - size / 2))));
  return from(look, Math.min(span('x', width), span('y', height)));
}

const cornersOf = (x: number, y: number, width: number, height: number): [number, number][] => [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];

/**
 * Draw the board.
 * @param ctx - A canvas, already scaled for the screen
 * @param size - Its width and height
 * @param circuit - What is on the canvas
 * @param look - From where it is seen
 * @param layers - What is shown
 */
export function drawBoard(
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number; font: string },
  circuit: { nodes: DigiNode[]; edges: DigiEdge[] },
  look: BoardLook,
  layers: ReadonlySet<BoardLayer>
): void {
  ctx.clearRect(0, 0, size.width, size.height);
  const { nodes, edges } = electricalCircuit(circuit.nodes, circuit.edges);
  if (nodes.length === 0) return;
  const places = placesOf(nodes, edges);
  const { parts, wires } = places;
  const see = camera(places, look, size.width, size.height);

  const face = (spots: Spot[], colour: string, shade: number): void => {
    ctx.beginPath();
    spots.map(see).forEach(({ x, y }, nth) => (nth === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.globalAlpha = shade;
    ctx.fillStyle = DEEP;
    ctx.fill();
    ctx.globalAlpha = 1;
  };
  const depthOf = (spots: Spot[]): number => spots.reduce((sum, spot) => sum + see(spot).depth, 0) / spots.length;
  const block = (corners: [number, number][], bottom: number, top: number, colour: string): void => {
    const sides = corners.map(([x, y], nth): Spot[] => {
      const [nextX, nextY] = corners[(nth + 1) % 4];
      return [[x, y, bottom], [nextX, nextY, bottom], [nextX, nextY, top], [x, y, top]];
    });
    sides.sort((a, b) => depthOf(b) - depthOf(a)).forEach((side) => face(side, colour, 0.35));
    face(corners.map(([x, y]): Spot => [x, y, top]), colour, 0);
  };

  if (layers.has('board')) {
    const { left, top, width, height } = boxOf(places);
    block(cornersOf(left - MARGIN, top - MARGIN, width + 2 * MARGIN, height + 2 * MARGIN), -THICKNESS, 0, BOARD);
  }

  if (layers.has('tracks')) {
    ctx.strokeStyle = COPPER;
    ctx.fillStyle = COPPER;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const { path } of wires) {
      const corners = wireCorners(path).map(({ x, y }) => see([x, y, 0]));
      ctx.lineWidth = 4 * corners[0].scale;
      ctx.beginPath();
      corners.forEach(({ x, y }, nth) => (nth === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
    }
    for (const { x, y, pins } of parts) {
      for (const { at } of pins) {
        const pad = see([x + at[0], y + at[1], 0]);
        ctx.beginPath();
        ctx.ellipse(pad.x, pad.y, 5 * pad.scale, 5 * pad.scale * Math.cos(look.tilt), 0, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }

  if (layers.has('parts')) {
    const farFirst = parts
      .map((part) => ({ part, depth: see([part.x + part.width / 2, part.y + part.height / 2, 0]).depth }))
      .sort((a, b) => b.depth - a.depth);
    for (const { part: { node, x, y, width, height } } of farFirst) {
      const { colour, height: tall, inset } = bodyOf(node.type);
      block(cornersOf(x + width * inset, y + height * inset, width * (1 - 2 * inset), height * (1 - 2 * inset)), 0, tall, colour);
    }
  }

  // Below its part from wherever the board is seen, and never behind another part.
  if (layers.has('names')) {
    ctx.fillStyle = layers.has('board') ? PAPER : COPPER;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const { node, x, y, width, height } of parts) {
      const { inset } = bodyOf(node.type);
      const middle = see([x + width / 2, y + height / 2, 0]);
      const corners = cornersOf(x + width * inset, y + height * inset, width * (1 - 2 * inset), height * (1 - 2 * inset));
      const lowest = Math.max(...corners.map(([cornerX, cornerY]) => see([cornerX, cornerY, 0]).y));
      ctx.font = `600 ${Math.max(9, 14 * middle.scale)}px ${size.font}`;
      ctx.fillText(node.data.label, middle.x, lowest + 3 * middle.scale);
    }
  }
}
