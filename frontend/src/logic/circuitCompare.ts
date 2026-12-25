/**
 * @file circuitCompare.ts
 * @description Shared comparison helpers for deciding whether a canvas update changed
 * anything relevant to simulation, netlists, diagnostics, or overlays (ignoring
 * drag positions, selection flags, and measured node dimensions).
 */

import type { DigiEdge, DigiNode } from '../types';

/**
 * Compare two nodes by identity, type, and data object reference (ignoring position,
 * selection, and measured dimensions).
 * @param a - Previous node
 * @param b - Current node
 * @returns True when the node's electrical identity and data reference are unchanged
 */
export function sameNodeData(a: DigiNode, b: DigiNode): boolean {
  return a === b || (a.id === b.id && a.type === b.type && a.data === b.data);
}

/**
 * Compare two nodes by fields that affect logic netlist structure.
 * @param a - Previous node
 * @param b - Current node
 * @returns True when logic-netlist inputs for this node are unchanged
 */
export function sameLogicNode(a: DigiNode, b: DigiNode): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.type === b.type &&
      a.data.label === b.data.label &&
      a.data.subcircuitRef === b.data.subcircuitRef)
  );
}

/**
 * Compare two nodes by fields that affect circuit health diagnostics.
 * @param a - Previous node
 * @param b - Current node
 * @returns True when circuit-health inputs for this node are unchanged
 */
export function sameHealthNode(a: DigiNode, b: DigiNode): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.type === b.type &&
      a.data.label === b.data.label &&
      a.data.autoBulk === b.data.autoBulk &&
      a.data.subcircuitRef === b.data.subcircuitRef &&
      a.data.simWarning === b.data.simWarning)
  );
}

/**
 * Compare two nodes by fields that affect transistor region and simulated counts.
 * @param a - Previous node
 * @param b - Current node
 * @returns True when region and simulation status fields are unchanged
 */
export function sameRegionNode(a: DigiNode, b: DigiNode): boolean {
  return (
    a === b ||
    (a.type === b.type &&
      a.data.region === b.data.region &&
      a.data.notSimulated === b.data.notSimulated)
  );
}

/**
 * Compare two node arrays element-by-element using a per-node matcher.
 * @param a - Previous nodes
 * @param b - Current nodes
 * @param match - Node equality predicate (defaults to sameNodeData)
 * @returns True when both arrays have the same length and every pair matches
 */
export function sameNodes(
  a: readonly DigiNode[],
  b: readonly DigiNode[],
  match: (x: DigiNode, y: DigiNode) => boolean = sameNodeData
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (!match(a[i], b[i])) return false;
  }
  return true;
}

/**
 * Check whether both edges (by reference) and nodes (by matcher) are unchanged.
 * @param prevNodes - Previous nodes
 * @param nextNodes - Current nodes
 * @param prevEdges - Previous edges
 * @param nextEdges - Current edges
 * @param match - Node equality predicate (defaults to sameNodeData)
 * @returns True when nothing relevant in the circuit changed
 */
export function sameCircuitInputs(
  prevNodes: readonly DigiNode[],
  nextNodes: readonly DigiNode[],
  prevEdges: readonly DigiEdge[],
  nextEdges: readonly DigiEdge[],
  match: (x: DigiNode, y: DigiNode) => boolean = sameNodeData
): boolean {
  return prevEdges === nextEdges && sameNodes(prevNodes, nextNodes, match);
}
