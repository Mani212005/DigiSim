/**
 * @file islands.ts
 * @description Partitions the canvas into electrically independent islands
 * (connected components of the node/edge graph) and classifies each as
 * digital (gates, I/O) or analog (resistors, sources, LEDs…). The simulate()
 * entry point routes each island to the matching solver: fully-analog islands
 * go to the MNA solver, everything else keeps today's digital semantics.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { ELEMENT } from '../library/elements';
import { highVolts, levelOfVolts } from '../wiring/highVolts';
import { isSupply, supplyVolts } from '../wiring/supplies';

/** Node types solved by the analog MNA engine. */
export const ANALOG_TYPES: ReadonlySet<string> = new Set([
  'vsource',
  'vdd',
  'ground',
  'resistor',
  'led',
  'analogSwitch',
  'potentiometer',
  'nmos',
  'pmos',
  'subckt',
  'port',
]);

/** Parts whose nets have voltages in between, which only the analog solver can find. */
const NEEDS_VOLTAGES: ReadonlySet<string> = new Set(['resistor', 'led', 'analogSwitch', 'potentiometer', 'hardware']);

const isSource = (node: DigiNode): boolean => isSupply(node) || node.type === 'vsource';

/**
 * The supply that a circuit runs on, which decides what is a 1 in it.
 * @param nodes - Parts of one circuit
 * @param high - Volts of a logic 1 on the canvas. Gates have no supply pin, so they run on these
 * @returns Volts
 */
export function supplyOf(nodes: DigiNode[], high: number): number {
  if (nodes.some(({ type }) => type === ELEMENT || type?.endsWith('Gate'))) return high;
  const highest = Math.max(...nodes.filter(isSource).map(supplyVolts));
  return highest > 0 ? highest : high;
}

/**
 * Whether levels are not enough for a circuit. That is so with a resistor or the like, and with a
 * source that is neither at 0 V nor at the supply, such as 2.5 V on the gates of a 5 V inverter.
 * @param nodes - Parts of one circuit
 * @param supply - Volts from supplyOf()
 * @returns True when it has to be solved in volts
 */
export function needsVoltages(nodes: DigiNode[], supply: number): boolean {
  return nodes.some((node) => NEEDS_VOLTAGES.has(node.type ?? '') || (isSource(node) && ![0, supply].includes(supplyVolts(node))));
}

/** One electrically independent sub-circuit of the canvas. */
export interface SimulationIsland {
  nodes: DigiNode[];
  edges: DigiEdge[];
  /** 'analog' when every node is an analog part or a hardware board (the MNA
   *  solver handles both since S3 pin stubs), or an Output that measures among
   *  them; 'digital' otherwise. */
  kind: 'digital' | 'analog';
  /** True when the island mixes analog parts with gates/IO (unsupported). */
  mixed: boolean;
}

/**
 * Split the canvas into connected components and classify each one.
 *
 * @param nodes - All canvas nodes
 * @param edges - All canvas edges
 * @returns Islands with their solver classification
 */
export function partitionIslands(
  nodes: DigiNode[],
  edges: DigiEdge[]
): SimulationIsland[] {
  // Union-find over node ids.
  const parent = new Map<string, string>(nodes.map((n) => [n.id, n.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let cursor = id;
    while (parent.get(cursor) !== root) {
      const next = parent.get(cursor)!;
      parent.set(cursor, root);
      cursor = next;
    }
    return root;
  };
  for (const edge of edges) {
    if (parent.has(edge.source) && parent.has(edge.target)) {
      parent.set(find(edge.source), find(edge.target));
    }
  }

  const groups = new Map<string, { nodes: DigiNode[]; edges: DigiEdge[] }>();
  for (const node of nodes) {
    const root = find(node.id);
    if (!groups.has(root)) groups.set(root, { nodes: [], edges: [] });
    groups.get(root)!.nodes.push(node);
  }
  for (const edge of edges) {
    if (parent.has(edge.source)) {
      groups.get(find(edge.source))?.edges.push(edge);
    }
  }

  const high = highVolts(nodes);
  return Array.from(groups.values()).map((group) => {
    const analogCount = group.nodes.filter((n) => ANALOG_TYPES.has(n.type ?? '')).length;
    // An Output only listens, so it can measure a voltage. Among transistors and
    // supplies alone it shows a logic level instead.
    const canMeasure = needsVoltages(group.nodes, supplyOf(group.nodes, high));
    const solvableCount = group.nodes.filter(
      (n) => ANALOG_TYPES.has(n.type ?? '') || n.type === 'hardware' || (canMeasure && n.type === 'output')
    ).length;
    return {
      ...group,
      // Boards bridge into the analog domain via pin stubs (S3); only islands
      // that also contain gates/IO fall back to digital semantics.
      kind:
        solvableCount === group.nodes.length && (analogCount > 0 || group.nodes.some((n) => n.type === 'output'))
          ? ('analog' as const)
          : ('digital' as const),
      mixed: analogCount > 0 && solvableCount < group.nodes.length,
    };
  });
}

/**
 * Work out the level of every source: of a supply symbol, and of the plus side of a voltage source.
 * @param nodes - Canvas parts
 * @param edges - Wires between parts
 * @returns The level by part. It is 'X' for a voltage that is no clear 0 or 1 on the supply of its circuit
 */
export function sourceLevels(nodes: DigiNode[], edges: DigiEdge[]): Map<string, 0 | 1 | 'X'> {
  const sources = nodes.filter(isSource);
  if (sources.length === 0) return new Map();
  const high = highVolts(nodes);
  // Nearly every canvas has one supply. Only with several does it matter which part is on which.
  const circuits = sources.every((node) => [0, high].includes(supplyVolts(node))) ? [{ nodes: sources }] : partitionIslands(nodes, edges);
  return new Map(
    circuits.flatMap((circuit) => {
      const supply = supplyOf(circuit.nodes, high);
      return circuit.nodes.filter(isSource).map((node): [string, 0 | 1 | 'X'] => [node.id, levelOfVolts(supplyVolts(node), supply)]);
    })
  );
}
