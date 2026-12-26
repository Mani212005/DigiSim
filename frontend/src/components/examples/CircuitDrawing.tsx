/**
 * @file CircuitDrawing.tsx
 * @description A small still picture of a circuit, drawn from its own parts and wires, so that it
 * always shows what the circuit really holds.
 */

import React from 'react';
import type { Position } from 'reactflow';
import type { DigiEdge, DigiNode } from '../../types';
import { terminalOf } from '../../logic/wiring/pins';
import { routeWire } from '../../logic/wiring/routeWire';
import type { RouteEnd } from '../../logic/wiring/routeWire';
import { CIRCUIT_ART } from '../../ui/parts/circuitArt';
import type { ArtPin } from '../../ui/parts/circuitArt';
import { INPUT_PINS, INPUT_SIZE, OUTPUT_PINS, OUTPUT_SIZE } from '../parts/IoNode';

interface Drawn {
  size: readonly [width: number, height: number];
  pins: ArtPin[];
  picture: React.ReactNode;
}

function drawn({ type = '', data }: DigiNode): Drawn | undefined {
  if (type === 'input') {
    return { size: INPUT_SIZE, pins: INPUT_PINS, picture: <><rect x={1} y={17.5} width={70} height={36} rx={18} /><path d="M20 28L42 35.5H72" /></> };
  }
  if (type === 'output') {
    return { size: OUTPUT_SIZE, pins: OUTPUT_PINS, picture: <><rect x={1} y={19.5} width={60} height={36} rx={18} /><circle cx={31} cy={37.5} r={9} /></> };
  }
  const art = CIRCUIT_ART[type];
  if (!art) return undefined;
  return {
    size: art.size,
    pins: art.pins,
    picture: <>{Object.entries(art.symbol.leads).map(([terminal, d]) => <path key={terminal} d={d} />)}{art.symbol.body(data)}</>,
  };
}

/** Room around the parts for the width of the lines. */
const EDGE = 8;

/** A circuit in small, fitted into its box. */
export function CircuitDrawing({ nodes, edges }: { nodes: DigiNode[]; edges: DigiEdge[] }): React.ReactElement {
  const parts = nodes.flatMap((node) => {
    const art = drawn(node);
    return art ? [{ ...art, id: node.id, ...node.position }] : [];
  });
  const endAt = (id: string, handle: string | null | undefined): RouteEnd | undefined => {
    const part = parts.find((one) => one.id === id);
    const pin = part?.pins.find(({ terminal }) => terminal === terminalOf(handle));
    return part && pin && { x: part.x + pin.at[0], y: part.y + pin.at[1], side: pin.side as Position };
  };

  const left = Math.min(...parts.map(({ x }) => x)) - EDGE;
  const top = Math.min(...parts.map(({ y }) => y)) - EDGE;
  const width = Math.max(...parts.map(({ x, size }) => x + size[0])) + EDGE - left;
  const height = Math.max(...parts.map(({ y, size }) => y + size[1])) + EDGE - top;

  return (
    <svg className="circuit-drawing" viewBox={`${left} ${top} ${width} ${height}`} aria-hidden="true">
      {edges.map(({ id, source, sourceHandle, target, targetHandle }) => {
        const [from, to] = [endAt(source, sourceHandle), endAt(target, targetHandle)];
        return from && to && <path key={id} className="circuit-drawing__wire" d={routeWire(from, to)} />;
      })}
      {parts.map(({ id, x, y, picture }) => <g key={id} transform={`translate(${x} ${y})`}>{picture}</g>)}
    </svg>
  );
}
