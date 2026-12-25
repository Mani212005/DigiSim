/**
 * @file drawnWires.ts
 * @description Turns the circuit's wires into what ReactFlow draws: a wire that carries a high level
 * lights up, and the one about to be joined stands out.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { levelAt } from '../../logic/simulation/digital';
import { isJunction } from '../../logic/wiring/pins';

/** Cached per-edge styled result so untouched wires keep stable references across renders. */
export interface DrawnWiresCache {
  edges: DigiEdge[];
  byId: Map<string, { raw: DigiEdge; isOn: boolean; isTarget: boolean; styled: DigiEdge }>;
}

/**
 * Style every wire for the canvas, reusing previous styled edge objects (and the previous
 * array reference when nothing changed) so ReactFlow does not re-render untouched wires.
 * @param nodes - Canvas nodes with their simulated levels
 * @param edges - Wires of the circuit
 * @param targetId - Wire that the one being drawn would join
 * @param cache - Optional mutable cache persisted across renders
 * @returns The wires to hand to ReactFlow
 */
export function drawnWires(
  nodes: DigiNode[],
  edges: DigiEdge[],
  targetId?: string,
  cache?: DrawnWiresCache
): DigiEdge[] {
  const byId = new Map<string, DigiNode>();
  for (const node of nodes) byId.set(node.id, node);

  const prevById = cache?.byId;
  const nextById = cache ? new Map<string, { raw: DigiEdge; isOn: boolean; isTarget: boolean; styled: DigiEdge }>() : null;
  let allSame = Boolean(cache && cache.edges.length === edges.length);

  const out: DigiEdge[] = new Array(edges.length);
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    // A dot and an output show the level of their wire. Otherwise ask what drives it.
    const reader =
      isJunction(source) || source?.type === 'output'
        ? source
        : isJunction(target) || target?.type === 'output'
          ? target
          : undefined;
    const isOn = (reader ? reader.data.value : source && levelAt(source, edge.sourceHandle)) === 1;
    const isTarget = edge.id === targetId;

    const prev = prevById?.get(edge.id);
    let styled: DigiEdge;
    if (prev && prev.raw === edge && prev.isOn === isOn && prev.isTarget === isTarget) {
      styled = prev.styled;
    } else {
      styled = {
        ...edge,
        type: 'wire',
        animated: isOn,
        // "nopan" keeps ReactFlow from panning when a wire is grabbed by finger.
        className: `nopan ${isOn ? 'edge-on' : 'edge-off'}${isTarget ? ' wire--target' : ''}`,
      };
      allSame = false;
    }
    if (allSame && cache && cache.edges[i] !== styled) allSame = false;
    out[i] = styled;
    nextById?.set(edge.id, { raw: edge, isOn, isTarget, styled });
  }

  if (cache) {
    if (allSame) {
      cache.byId = nextById!;
      return cache.edges;
    }
    cache.edges = out;
    cache.byId = nextById!;
  }
  return out;
}
