/**
 * @file drawnWires.ts
 * @description Turns the circuit's wires into what ReactFlow draws: a wire that carries a high level
 * lights up, one with current in it shows the flow, and the one about to be joined stands out.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { levelAt } from '../../logic/simulation/digital';
import { isJunction } from '../../logic/wiring/pins';

/** How the dashes move along a wire. */
export interface WireFlow {
  /** Time for one dash to reach the place of the next. */
  seconds: number;
  backwards: boolean;
}

/** Current that counts for a wire that is only known to carry a 1, in amperes. */
const LOGIC_CURRENT = 0.005;
/** Below this a wire counts as still. */
const NO_CURRENT = 1e-6;

/** More current moves faster, in steps, so that a small change does not restart the movement. */
function flowOf(current: number): WireFlow | undefined {
  const size = Math.abs(current);
  if (size < NO_CURRENT) return undefined;
  return { seconds: size < 0.001 ? 1.6 : size < 0.02 ? 1 : 0.5, backwards: current < 0 };
}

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
    const [source, target] = [byId.get(edge.source), byId.get(edge.target)];
    // A dot and an output show the level of their wire. Otherwise ask what drives it.
    const reader = [source, target].find((node) => isJunction(node) || node?.type === 'output');
    const isOn = (reader ? reader.data.value : source && levelAt(source, edge.sourceHandle)) === 1;
    const current = source?.data.current ?? (isJunction(source) ? target?.data.current : 0) ?? 0;
    return {
      ...edge,
      type: 'wire',
      animated: false, // ReactFlow's own dashes would break up the wire.
      data: flowOf(current || (isOn ? LOGIC_CURRENT : 0)),
      // "nopan" keeps ReactFlow from panning when a wire is grabbed by finger.
      className: `nopan ${isOn ? 'edge-on' : 'edge-off'}${edge.id === targetId ? ' wire--target' : ''}`,
    };
  });
}
