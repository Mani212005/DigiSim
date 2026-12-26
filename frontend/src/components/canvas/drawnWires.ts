/**
 * @file drawnWires.ts
 * @description Turns the circuit's wires into what ReactFlow draws: a wire has the colour of what it
 * carries, one with current in it shows the flow, and the one about to be joined stands out. A
 * wire that looks as before stays the same object, so that it is not drawn again.
 */

import type { DigiEdge, DigiNode } from '../../types';
import type { CircuitLevels, Level } from './levels';
import { wireCurrents } from './wireCurrents';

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

/** Speed of the dashes on a wire between logic parts, as if this many amperes flowed. */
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
 * The one rule for moving dashes. Between logic parts they mean that the wire is 1. On a wire with a
 * transistor, a source, a resistor or a meter they mean amperes, so the current has to be known.
 */
function movement(edgeId: string, level: Level, { logicWires }: CircuitLevels, currents: ReadonlyMap<string, number>): WireFlow | undefined {
  if (logicWires.has(edgeId)) return level === 'high' ? flowOf(LOGIC_CURRENT) : undefined;
  return flowOf(currents.get(edgeId) ?? 0);
}

const isSameFlow = (a: WireFlow | undefined, b: WireFlow | undefined): boolean =>
  a?.seconds === b?.seconds && a?.backwards === b?.backwards;

/**
 * Style every wire for the canvas.
 * @param nodes - Canvas nodes with their simulated levels
 * @param edges - Wires of the circuit
 * @param levels - What every wire carries
 * @param targetId - Wire that the one being drawn would join
 * @param cache - The last result, which this call replaces
 * @returns The wires to hand to ReactFlow: the same array when nothing looks different
 */
export function drawnWires(nodes: DigiNode[], edges: DigiEdge[], levels: CircuitLevels, targetId?: string, cache?: DrawnWiresCache): DigiEdge[] {
  const currents = wireCurrents(nodes, edges);
  const drawn = edges.map((edge): DigiEdge => {
    const level = levels.wires.get(edge.id) ?? 'open';
    // "nopan" keeps ReactFlow from panning when a wire is grabbed by finger.
    const className = `nopan wire--${level}${edge.id === targetId ? ' wire--target' : ''}`;
    const data = movement(edge.id, level, levels, currents);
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
