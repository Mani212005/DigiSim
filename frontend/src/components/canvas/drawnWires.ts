/**
 * @file drawnWires.ts
 * @description Turns the circuit's wires into what ReactFlow draws: a wire that carries a high level
 * lights up, one with current in it shows the flow, and the one about to be joined stands out. A
 * wire that looks as before stays the same object, so that it is not drawn again.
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

/** What the last call returned, to compare with. */
export interface DrawnWiresCache {
  edges: DigiEdge[];
  byId: Map<string, { raw: DigiEdge; styled: DigiEdge }>;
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

/** Everything that decides how a wire looks. */
function lookOf(edge: DigiEdge, byId: Map<string, DigiNode>, targetId?: string): { className: string; data?: WireFlow } {
  const [source, target] = [byId.get(edge.source), byId.get(edge.target)];
  // A dot and an output show the level of their wire. Otherwise ask what drives it.
  const reader = [source, target].find((node) => isJunction(node) || node?.type === 'output');
  const isOn = (reader ? reader.data.value : source && levelAt(source, edge.sourceHandle)) === 1;
  const current = source?.data.current ?? (isJunction(source) ? target?.data.current : 0) ?? 0;
  return {
    data: flowOf(current || (isOn ? LOGIC_CURRENT : 0)),
    // "nopan" keeps ReactFlow from panning when a wire is grabbed by finger.
    className: `nopan ${isOn ? 'edge-on' : 'edge-off'}${edge.id === targetId ? ' wire--target' : ''}`,
  };
}

const isSameFlow = (a: WireFlow | undefined, b: WireFlow | undefined): boolean =>
  a?.seconds === b?.seconds && a?.backwards === b?.backwards;

/**
 * Style every wire for the canvas.
 * @param nodes - Canvas nodes with their simulated levels
 * @param edges - Wires of the circuit
 * @param targetId - Wire that the one being drawn would join
 * @param cache - The last result, which this call replaces
 * @returns The wires to hand to ReactFlow: the same array when nothing looks different
 */
export function drawnWires(nodes: DigiNode[], edges: DigiEdge[], targetId?: string, cache?: DrawnWiresCache): DigiEdge[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const drawn = edges.map((edge): DigiEdge => {
    const { className, data } = lookOf(edge, byId, targetId);
    const last = cache?.byId.get(edge.id);
    if (last && last.raw === edge && last.styled.className === className && isSameFlow(last.styled.data, data)) return last.styled;
    // ReactFlow's own dashes would break up the wire.
    return { ...edge, type: 'wire', animated: false, className, data };
  });
  if (!cache) return drawn;

  const isSame = drawn.length === cache.edges.length && drawn.every((edge, nth) => edge === cache.edges[nth]);
  if (!isSame) cache.edges = drawn;
  cache.byId = new Map(edges.map((raw, nth) => [raw.id, { raw, styled: drawn[nth] }]));
  return cache.edges;
}
