/**
 * @file editWires.ts
 * @description Edits a circuit's wires: join to a terminal or to any point of a wire, delete, and
 * copy. Every edit leaves the wires tidy: a junction that no longer joins three wires goes away and
 * the wire through it becomes one again. Pure functions, so undo is just the previous circuit.
 */

import type { DigiEdge, DigiNode, ProjectState } from '../../types';
import { findNets, pinsOf } from './nets';
import { JUNCTION, JUNCTION_SIZE, handleAs, isJunction, pinRole, terminalOf } from './pins';
import type { Pin } from './pins';

export interface Point {
  x: number;
  y: number;
}

/** Where a new wire begins or ends: a terminal, or a point on a wire. */
export type Attachment = (Pin & Point) | ({ edgeId: string } & Point);

/** Gives an id that nothing on the canvas uses. */
export type NewId = () => string;

const samePin = (a: Pin, b: Pin): boolean =>
  a.nodeId === b.nodeId && terminalOf(a.handle) === terminalOf(b.handle) && (a.type === b.type || a.handle !== null);

const makeJunction = (id: string, { x, y }: Point): DigiNode => ({
  id,
  type: JUNCTION,
  position: { x: x - JUNCTION_SIZE / 2, y: y - JUNCTION_SIZE / 2 },
  data: { label: '' },
});

const dot = (nodeId: string, type: Pin['type']): Pin => ({ nodeId, handle: type === 'source' ? 's:dot' : 't:dot', type });

/**
 * Lay a wire between two pins, turning it round if only that way fits their handles.
 * @returns The wire, or null when neither pin can be the start of one
 */
function makeWire(id: string, a: Pin, b: Pin, byId: Map<string, DigiNode>): DigiEdge | null {
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    const sourceHandle = handleAs(byId.get(from.nodeId)!, from, 'source');
    const targetHandle = handleAs(byId.get(to.nodeId)!, to, 'target');
    if (sourceHandle !== undefined && targetHandle !== undefined) {
      return { id, source: from.nodeId, sourceHandle, target: to.nodeId, targetHandle };
    }
  }
  return null;
}

/** Whether a wire already runs straight between two pins. */
const isWired = (edges: DigiEdge[], a: Pin, b: Pin): boolean =>
  edges.some((edge) => {
    const [from, to] = pinsOf(edge);
    return (samePin(from, a) && samePin(to, b)) || (samePin(from, b) && samePin(to, a));
  });

/**
 * Cut a wire at a point and put a junction there.
 * @returns The circuit with the junction, and the pin to join to
 */
function splitWire(circuit: ProjectState, edgeId: string, at: Point, newId: NewId): { circuit: ProjectState; pin: Pin } | null {
  const edge = circuit.edges.find(({ id }) => id === edgeId);
  if (!edge) return null;
  const junction = makeJunction(newId(), at);
  const [from, to] = pinsOf(edge);
  const half = (part: Partial<DigiEdge>): DigiEdge => ({ ...edge, id: `w${newId()}`, selected: false, ...part });
  return {
    circuit: {
      nodes: circuit.nodes.concat(junction),
      edges: circuit.edges.flatMap((e) =>
        e === edge
          ? [
              half({ source: from.nodeId, target: junction.id, targetHandle: 't:dot' }),
              half({ source: junction.id, sourceHandle: 's:dot', target: to.nodeId }),
            ]
          : [e]
      ),
    },
    pin: dot(junction.id, 'source'),
  };
}

/**
 * Draw a wire between two places.
 * @param circuit - Circuit to change
 * @param from - Where the wire was started
 * @param to - Where it was dropped
 * @param newId - Source of unused ids
 * @returns The new circuit, or null when the two cannot be joined or already are
 */
export function connect(circuit: ProjectState, from: Attachment, to: Attachment, newId: NewId): ProjectState | null {
  if ('edgeId' in from && 'edgeId' in to && from.edgeId === to.edgeId) return null;
  // A wire from a terminal back onto a wire that is already on it would only double that wire.
  for (const [end, other] of [
    [from, to],
    [to, from],
  ]) {
    if ('edgeId' in end || !('edgeId' in other)) continue;
    const edge = circuit.edges.find(({ id }) => id === other.edgeId);
    if (edge && pinsOf(edge).some((pin) => samePin(pin, end))) return null;
  }

  let next = circuit;
  const pins: Pin[] = [];
  for (const end of [from, to]) {
    if (!('edgeId' in end)) {
      pins.push(end);
      continue;
    }
    const split = splitWire(next, end.edgeId, end, newId);
    if (!split) return null;
    next = split.circuit;
    pins.push(split.pin);
  }

  const [a, b] = pins;
  const byId = new Map(next.nodes.map((node) => [node.id, node]));
  if (samePin(a, b) || isWired(next.edges, a, b)) return null;
  const roles = [a, b].map((pin) => pinRole(byId.get(pin.nodeId)!, pin));
  // Two outputs would fight over the wire.
  if (roles[0] === 'out' && roles[1] === 'out') return null;

  const wire = makeWire(`w${newId()}`, a, b, byId);
  if (wire) return { nodes: next.nodes, edges: next.edges.concat(wire) };

  // Two inputs: neither can start a wire, so both hang on a corner between them.
  const corner = makeJunction(newId(), { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
  byId.set(corner.id, corner);
  return {
    nodes: next.nodes.concat(corner),
    edges: next.edges.concat([a, b].map((pin) => makeWire(`w${newId()}`, dot(corner.id, 'source'), pin, byId)!)),
  };
}

/**
 * Whether a wire between two places would join anything, without drawing it.
 * @param circuit - Circuit on the canvas
 * @param from - Where the wire was started
 * @param to - Where it would be dropped
 * @returns True when `connect` would accept it
 */
export function canConnect(circuit: ProjectState, from: Attachment, to: Attachment): boolean {
  let count = 0;
  return connect(circuit, from, to, () => `preview-${++count}`) !== null;
}

/**
 * Remove junctions that no longer join anything: a loose end goes away with its wire, and a
 * junction between two wires leaves one wire. A corner between two inputs has to stay.
 * @param circuit - Circuit after an edit
 * @returns The tidy circuit
 */
export function healWires(circuit: ProjectState): ProjectState {
  let { nodes, edges } = circuit;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const pending = nodes.filter(isJunction).map(({ id }) => id);
  while (pending.length > 0) {
    const id = pending.pop()!;
    if (!byId.has(id)) continue;
    const touching = edges.filter(({ source, target }) => source === id || target === id);
    if (touching.length > 2) continue;
    const ends = touching.map((edge) => pinsOf(edge).find(({ nodeId }) => nodeId !== id));

    let merged: DigiEdge | null = null;
    if (touching.length === 2 && ends[0] && ends[1] && !samePin(ends[0], ends[1])) {
      merged = makeWire(touching[0].id, ends[0], ends[1], byId);
      if (!merged) continue;
    }
    edges = edges.filter((edge) => !touching.includes(edge));
    if (merged && !isWired(edges, ends[0]!, ends[1]!)) edges = edges.concat(merged);
    byId.delete(id);
    for (const end of ends) if (end && isJunction(byId.get(end.nodeId))) pending.push(end.nodeId);
  }
  if (byId.size < nodes.length) nodes = nodes.filter((node) => byId.has(node.id));
  return { nodes, edges };
}

/**
 * Delete parts and wires.
 * @param circuit - Circuit to change
 * @param nodeIds - Parts to delete, with the wires on them
 * @param edgeIds - Wires to delete
 * @returns The tidy circuit
 */
export function remove(circuit: ProjectState, nodeIds: ReadonlySet<string>, edgeIds: ReadonlySet<string>): ProjectState {
  return healWires({
    nodes: circuit.nodes.filter(({ id }) => !nodeIds.has(id)),
    edges: circuit.edges.filter(({ id, source, target }) => !edgeIds.has(id) && !nodeIds.has(source) && !nodeIds.has(target)),
  });
}

/**
 * Take parts out of a circuit with every wire between them. Junctions come along even when they
 * were not chosen themselves, so parts joined through one stay joined.
 * @param circuit - Circuit to take from
 * @param ids - Chosen parts
 * @returns The parts and the wires that run only between them
 */
export function extract(circuit: ProjectState, ids: ReadonlySet<string>): ProjectState {
  const nodes = circuit.nodes.filter((node) => ids.has(node.id) || isJunction(node));
  const kept = new Set(nodes.map(({ id }) => id));
  return healWires({ nodes, edges: circuit.edges.filter(({ source, target }) => kept.has(source) && kept.has(target)) });
}

/**
 * Add a copy of some parts and the wires between them, and select the copy.
 * @param circuit - Circuit to change
 * @param ids - Parts to copy
 * @param offset - How far from the originals to put the copy
 * @param newId - Source of unused ids
 * @returns The circuit with the copy
 */
export function duplicate(circuit: ProjectState, ids: ReadonlySet<string>, offset: Point, newId: NewId): ProjectState {
  const original = extract(circuit, ids);
  const copyOf = new Map(original.nodes.map(({ id }) => [id, newId()]));
  return {
    nodes: circuit.nodes
      .map((node) => (node.selected ? { ...node, selected: false } : node))
      .concat(
        original.nodes.map((node) => ({
          ...node,
          id: copyOf.get(node.id)!,
          selected: true,
          position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
          data: { ...node.data },
        }))
      ),
    edges: circuit.edges.concat(
      original.edges.map((edge) => ({
        ...edge,
        id: `w${newId()}`,
        source: copyOf.get(edge.source)!,
        target: copyOf.get(edge.target)!,
        selected: false,
      }))
    ),
  };
}

/**
 * Put each junction between the parts it joins, after the parts were moved elsewhere.
 * @param nodes - Canvas nodes with the parts in their new places
 * @param edges - Canvas wires
 * @returns The nodes with the junctions in place
 */
export function settleJunctions(nodes: DigiNode[], edges: DigiEdge[]): DigiNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const nets = findNets(nodes, edges);
  return nodes.map((node) => {
    const pins = isJunction(node) ? nets.find(({ junctions }) => junctions.includes(node.id))?.pins : undefined;
    if (!pins || pins.length === 0) return node;
    const places = pins.map(({ nodeId }) => byId.get(nodeId)!.position);
    const mean = (axis: 'x' | 'y'): number => places.reduce((sum, place) => sum + place[axis], 0) / places.length;
    return { ...node, position: { x: mean('x'), y: mean('y') } };
  });
}
