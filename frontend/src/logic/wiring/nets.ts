/**
 * @file nets.ts
 * @description Turns drawn wires into electrical connections. A net is everything joined by wires
 * and junctions. The solvers, checks and exporters only know wires that run from one part to
 * another, so they read a circuit through electricalEdges, where the junctions are gone and
 * every wire runs from what drives the net to what listens to it.
 */

import type { DigiEdge, DigiNode } from '../../types';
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
export function findNets(nodes: DigiNode[], edges: DigiEdge[]): Net[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.has(root)) root = parent.get(root)!;
    if (root !== key) parent.set(key, root);
    return root;
  };
  /** One key per electrical point. An unnamed source and target handle of a part are two points. */
  const keyOf = (pin: Pin): string => {
    const node = byId.get(pin.nodeId)!;
    if (isJunction(node)) return pin.nodeId;
    const side = pinRole(node, pin) === 'both' ? '' : pinRole(node, pin);
    return `${pin.nodeId}/${terminalOf(pin.handle)}/${side}`;
  };

  const wires = edges.filter(({ source, target }) => byId.has(source) && byId.has(target));
  for (const wire of wires) {
    const [a, b] = pinsOf(wire).map((pin) => find(keyOf(pin)));
    if (a !== b) parent.set(a, b);
  }

  const nets = new Map<string, Net>();
  const seen = new Set<string>();
  for (const wire of wires) {
    const root = find(keyOf(sourcePin(wire)));
    const net = nets.get(root) ?? { pins: [], junctions: [], edges: [] };
    nets.set(root, net);
    net.edges.push(wire);
    for (const pin of pinsOf(wire)) {
      const key = keyOf(pin);
      if (seen.has(key)) continue;
      seen.add(key);
      if (isJunction(byId.get(pin.nodeId))) net.junctions.push(pin.nodeId);
      else net.pins.push(pin);
    }
  }
  return Array.from(nets.values());
}

/**
 * Wire a net's parts to each other directly, from what drives it to everything else.
 * @param net - A net
 * @param byId - Parts by id
 * @returns Wires without junctions
 */
function directWires(net: Net, byId: Map<string, DigiNode>): DigiEdge[] {
  const withRole = (role: string): Pin[] => net.pins.filter((pin) => pinRole(byId.get(pin.nodeId)!, pin) === role);
  const terminals = withRole('both');
  const drivers = withRole('out');
  // Without a driver, one electrical terminal stands for the net.
  const from = drivers.length > 0 ? drivers : terminals.splice(0, 1);
  const to = [...terminals, ...withRole('in')];
  const handle = (pin: Pin, type: Pin['type']): string | null => handleAs(byId.get(pin.nodeId)!, pin, type) ?? pin.handle;
  return from.flatMap((a) =>
    to.map((b) => ({
      id: `net:${a.nodeId}/${terminalOf(a.handle)}>${b.nodeId}/${terminalOf(b.handle)}`,
      source: a.nodeId,
      sourceHandle: handle(a, 'source'),
      target: b.nodeId,
      targetHandle: handle(b, 'target'),
    }))
  );
}

/**
 * The circuit's wires as the solvers need them. Nets that are already drawn as plain wires from
 * a driver to a listener are passed on unchanged.
 * @param nodes - Canvas nodes
 * @param edges - Canvas wires
 * @returns Wires between parts only
 */
export function electricalEdges(nodes: DigiNode[], edges: DigiEdge[]): DigiEdge[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  /** A wire that starts at a listener, as when two inputs are wired together. */
  const isBackwards = (edge: DigiEdge): boolean => {
    const node = byId.get(edge.source);
    return node !== undefined && pinRole(node, sourcePin(edge)) === 'in';
  };
  if (!nodes.some(isJunction) && !edges.some(isBackwards)) return edges;
  return findNets(nodes, edges).flatMap((net) =>
    net.junctions.length > 0 || net.edges.some(isBackwards) ? directWires(net, byId) : net.edges
  );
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
