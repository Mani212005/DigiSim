/**
 * @file CircuitDrawing.tsx
 * @description A small still picture of a circuit, drawn from its own parts and wires, so that it
 * always shows what the circuit really holds.
 */

import React from 'react';
import type { DigiEdge, DigiNode } from '../../types';
import { CIRCUIT_ART } from '../../ui/parts/circuitArt';
import { boxOf, placesOf } from '../parts/partPlaces';

/** A switch and a lamp, simpler than on the canvas because they are so small here. */
const INPUT = <><rect x={1} y={17.5} width={70} height={36} rx={18} /><path d="M20 28L42 35.5H72" /></>;
const OUTPUT = <><rect x={1} y={19.5} width={60} height={36} rx={18} /><circle cx={31} cy={37.5} r={9} /></>;

function pictureOf({ type = '', data }: DigiNode): React.ReactNode {
  if (type === 'input') return INPUT;
  if (type === 'output') return OUTPUT;
  const art = CIRCUIT_ART[type]?.symbol;
  return art && <>{Object.entries(art.leads).map(([terminal, d]) => <path key={terminal} d={d} />)}{art.body(data)}</>;
}

/** How much nearer the parts stand than on the canvas. With all of its room they would be too small to know. */
const NEARER = { x: 0.58, y: 0.72 };

/** Every part the same size, with its middle nearer to the others. */
function movedNearer(nodes: DigiNode[]): DigiNode[] {
  return placesOf(nodes, []).parts.map(({ node, x, y, width, height }) => ({
    ...node,
    position: { x: (x + width / 2) * NEARER.x - width / 2, y: (y + height / 2) * NEARER.y - height / 2 },
  }));
}

/** Room around the parts for the width of the lines. */
const EDGE = 8;

/** A circuit in small, fitted into its box. */
export function CircuitDrawing({ nodes, edges }: { nodes: DigiNode[]; edges: DigiEdge[] }): React.ReactElement {
  const places = placesOf(movedNearer(nodes), edges);
  const { left, top, width, height } = boxOf(places);
  return (
    <svg className="circuit-drawing" viewBox={`${left - EDGE} ${top - EDGE} ${width + 2 * EDGE} ${height + 2 * EDGE}`} aria-hidden="true">
      {places.wires.map(({ id, path }) => <path key={id} className="circuit-drawing__wire" d={path} />)}
      {places.parts.map(({ node, x, y }) => <g key={node.id} transform={`translate(${x} ${y})`}>{pictureOf(node)}</g>)}
    </svg>
  );
}
