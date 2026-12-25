/**
 * @file nets.ts
 * @description Turns drawn wires into electrical connections. A net is everything joined by wires
 * and junctions. The solvers, checks and exporters only know wires that run from one part to
 * another, so they read a circuit through electricalEdges, where the junctions are gone and
 * every wire runs from what drives the net to what listens to it.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode } from '../../types';
import { getElementLookup } from '../library/personalLibrary';
import { handleAs, isJunction, pinRole, terminalOf } from './pins';
import type { Pin } from './pins';

/** All wires that touch each other, with what they connect. */
export interface Net {
  /** Terminals of parts on this net, each once. */
  pins: Pin[];
  junctions: string[];
  edges: DigiEdge[];
}

const sourcePin = (edge: DigiEdge): Pin => ({ nodeId: edge.source, handle: edge.sourceHandle ?? null, type: 'source' });
const targetPin = (edge: DigiEdge): Pin => ({ nodeId: edge.target, handle: edge.targetHandle ?? null, type: 'target' });

/** Both ends of a wire. */
export const pinsOf = (edge: DigiEdge): [Pin, Pin] => [sourcePin(edge), targetPin(edge)];

/**
 * Group wires into nets.
 * @param nodes - Canvas nodes
 * @param edges - Canvas wires
 * @returns The nets, in the order of their first wire
 */
export function findNets(
  nodes: DigiNode[],
  edges: DigiEdge[],
  lookupElement: (id: string | undefined) => CustomComponentDefinition | undefined = getElementLookup()
): Net[] {
  const byId = new Map<string, DigiNode>();
  for (const node of nodes) byId.set(node.id, node);
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.has(root)) root = parent.get(root)!;
    if (root !== key) parent.set(key, root);
    return root;
  };
  /** One key per electrical point. An unnamed source and target handle of a part are two points. */
  const keyOf = (node: DigiNode, pin: Pin): string => {
    if (isJunction(node)) return pin.nodeId;
    const role = pinRole(node, pin, lookupElement);
    const side = role === 'both' ? '' : role;
    return `${pin.nodeId}/${terminalOf(pin.handle)}/${side}`;
  };

  const wires: DigiEdge[] = [];
  for (const wire of edges) {
    const src = byId.get(wire.source);
    const tgt = byId.get(wire.target);
    if (!src || !tgt) continue;
    wires.push(wire);
    const a = find(keyOf(src, sourcePin(wire)));
    const b = find(keyOf(tgt, targetPin(wire)));
    if (a !== b) parent.set(a, b);
  }

  const nets = new Map<string, Net>();
  const seen = new Set<string>();
  for (const wire of wires) {
    const src = byId.get(wire.source)!;
    const tgt = byId.get(wire.target)!;
    const sPin = sourcePin(wire);
    const tPin = targetPin(wire);
    const sKey = keyOf(src, sPin);
    const root = find(sKey);
    let net = nets.get(root);
    if (!net) {
      net = { pins: [], junctions: [], edges: [] };
      nets.set(root, net);
    }
    net.edges.push(wire);
    if (!seen.has(sKey)) {
      seen.add(sKey);
      if (isJunction(src)) net.junctions.push(sPin.nodeId);
      else net.pins.push(sPin);
    }
    const tKey = keyOf(tgt, tPin);
    if (!seen.has(tKey)) {
      seen.add(tKey);
      if (isJunction(tgt)) net.junctions.push(tPin.nodeId);
      else net.pins.push(tPin);
    }
  }
  return Array.from(nets.values());
}

/**
 * Wire a net's parts to each other directly, from what drives it to everything else.
 * @param net - A net
 * @param byId - Parts by id
 * @param lookupElement - Snapshot element lookup
 * @returns Wires without junctions
 */
function directWires(
  net: Net,
  byId: Map<string, DigiNode>,
  lookupElement: (id: string | undefined) => CustomComponentDefinition | undefined
): DigiEdge[] {
  const terminals: Pin[] = [];
  const drivers: Pin[] = [];
  const listeners: Pin[] = [];
  for (const pin of net.pins) {
    const role = pinRole(byId.get(pin.nodeId)!, pin, lookupElement);
    if (role === 'both') terminals.push(pin);
    else if (role === 'out') drivers.push(pin);
    else listeners.push(pin);
  }
  // Without a driver, one electrical terminal stands for the net.
  const from = drivers.length > 0 ? drivers : terminals.splice(0, 1);
  const to = [...terminals, ...listeners];
  const handle = (pin: Pin, type: Pin['type']): string | null =>
    handleAs(byId.get(pin.nodeId)!, pin, type, lookupElement) ?? pin.handle;
  const out: DigiEdge[] = [];
  for (const a of from) {
    const aTerm = terminalOf(a.handle);
    const aHandle = handle(a, 'source');
    for (const b of to) {
      out.push({
        id: `net:${a.nodeId}/${aTerm}>${b.nodeId}/${terminalOf(b.handle)}`,
        source: a.nodeId,
        sourceHandle: aHandle,
        target: b.nodeId,
        targetHandle: handle(b, 'target'),
      });
    }
  }
  return out;
}

/**
 * The circuit's wires as the solvers need them. Nets that are already drawn as plain wires from
 * a driver to a listener are passed on unchanged.
 * @param nodes - Canvas nodes
 * @param edges - Canvas wires
 * @returns Wires between parts only
 */
export function electricalEdges(nodes: DigiNode[], edges: DigiEdge[]): DigiEdge[] {
  const lookup = getElementLookup();
  const byId = new Map<string, DigiNode>();
  let hasJunction = false;
  for (const node of nodes) {
    byId.set(node.id, node);
    if (isJunction(node)) hasJunction = true;
  }
  /** A wire that starts at a listener, as when two inputs are wired together. */
  const isBackwards = (edge: DigiEdge): boolean => {
    const node = byId.get(edge.source);
    return node !== undefined && pinRole(node, sourcePin(edge), lookup) === 'in';
  };
  if (!hasJunction && !edges.some(isBackwards)) return edges;
  const out: DigiEdge[] = [];
  for (const net of findNets(nodes, edges, lookup)) {
    const items = net.junctions.length > 0 || net.edges.some(isBackwards) ? directWires(net, byId, lookup) : net.edges;
    for (const edge of items) out.push(edge);
  }
  return out;
}

/**
 * The circuit as parts and the wires between them, for everything that lists or measures parts.
 * @param nodes - Canvas nodes
 * @param edges - Canvas wires
 * @returns The same circuit without junctions
 */
export function electricalCircuit(nodes: DigiNode[], edges: DigiEdge[]): { nodes: DigiNode[]; edges: DigiEdge[] } {
  return {
    nodes: nodes.some(isJunction) ? nodes.filter((node) => !isJunction(node)) : nodes,
    edges: electricalEdges(nodes, edges),
  };
}
