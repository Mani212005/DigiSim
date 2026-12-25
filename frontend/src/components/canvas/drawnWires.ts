/**
 * @file drawnWires.ts
 * @description Turns the circuit's wires into what ReactFlow draws: a wire that carries a high level
 * lights up, and the one about to be joined stands out.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { isJunction } from '../../logic/wiring/pins';

/**
 * Style every wire for the canvas.
 * @param nodes - Canvas nodes with their simulated levels
 * @param edges - Wires of the circuit
 * @param targetId - Wire that the one being drawn would join
 * @returns The wires to hand to ReactFlow
 */
export function drawnWires(nodes: DigiNode[], edges: DigiEdge[], targetId?: string): DigiEdge[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return edges.map((edge) => {
    const ends = [byId.get(edge.source), byId.get(edge.target)];
    const isOn = (ends.find(isJunction) ?? ends[0])?.data.value === 1;
    return {
      ...edge,
      type: 'wire',
      animated: isOn,
      // "nopan" keeps ReactFlow from panning when a wire is grabbed by finger.
      className: `nopan ${isOn ? 'edge-on' : 'edge-off'}${edge.id === targetId ? ' wire--target' : ''}`,
    };
  });
}
