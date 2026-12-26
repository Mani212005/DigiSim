/**
 * @file cases.ts
 * @description The truth table to show. A small circuit shows all its outputs at once; a larger one
 * shows one output at a time, with only the inputs that reach it.
 */

import { findCircuits, generateTruthTable } from '../../logic/circuitAnalysis';
import { getElementLookup } from '../../logic/library/personalLibrary';
import { findNets } from '../../logic/wiring/nets';
import { pinRole } from '../../logic/wiring/pins';
import type { Circuit, DigiEdge, DigiNode, TruthTable, TruthTableColumn } from '../../types';

/** More inputs or outputs than this get one output at a time. */
const FEW = 3;
/** Sixteen rows can still be read. */
export const MOST_INPUTS = 4;

/** They hold their wire on their own, so nothing behind them reaches it. */
const HOLDS_ITSELF: ReadonlySet<string> = new Set(['vdd', 'vsource', 'ground', 'clockSource']);

export interface Cases {
  table: TruthTable;
  /** The outputs to choose from, or none when the table shows them all. */
  choices: TruthTableColumn[];
  /** The output that is shown, when there is a choice. */
  chosen?: TruthTableColumn;
  /** Inputs that reach the output but have no column. They stay as they are. */
  left: number;
}

/**
 * Find the inputs that can change an output: back along the wires, through all parts, and never out
 * through a pin that only listens.
 */
export function inputsReaching(outputId: string, nodes: DigiNode[], edges: DigiEdge[]): Set<string> {
  const lookup = getElementLookup();
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const nets = findNets(nodes, edges, lookup);
  const netsOf = new Map<string, number[]>();
  nets.forEach(({ pins }, nth) => pins.forEach(({ nodeId }) => netsOf.set(nodeId, [...(netsOf.get(nodeId) ?? []), nth])));

  const inputs = new Set<string>();
  const seenParts = new Set([outputId]);
  const seenNets = new Set<number>();
  const waiting = [...(netsOf.get(outputId) ?? [])];
  while (waiting.length > 0) {
    const nth = waiting.pop()!;
    if (seenNets.has(nth)) continue;
    seenNets.add(nth);
    for (const pin of nets[nth].pins) {
      const node = byId.get(pin.nodeId);
      if (!node || seenParts.has(node.id) || pinRole(node, pin, lookup) === 'in') continue;
      // The gate of a transistor takes no part in what its wire carries.
      if ((node.type === 'nmos' || node.type === 'pmos') && /^(?:[st]:)?g$/.test(pin.handle ?? '')) continue;
      if (HOLDS_ITSELF.has(node.type ?? '')) continue;
      seenParts.add(node.id);
      if (node.type === 'input') inputs.add(node.id);
      else waiting.push(...(netsOf.get(node.id) ?? []));
    }
  }
  return inputs;
}

/**
 * Work out the table.
 * @param nodes - Parts
 * @param edges - Wires
 * @param outputId - The output the user chose, for a circuit that shows one at a time
 * @returns The table, or undefined without an input that is wired to an output
 */
export function findCases(nodes: DigiNode[], edges: DigiEdge[], outputId?: string): Cases | undefined {
  const circuits = findCircuits(nodes, edges);
  if (circuits.length === 0) return undefined;
  const all: Circuit = {
    id: 'all',
    name: '',
    nodeIds: circuits.flatMap(({ nodeIds }) => nodeIds),
    inputIds: circuits.flatMap(({ inputIds }) => inputIds),
    outputIds: circuits.flatMap(({ outputIds }) => outputIds),
  };
  if (all.inputIds.length <= FEW && all.outputIds.length <= FEW) return { table: generateTruthTable(all, nodes, edges), choices: [], left: 0 };

  const labels = new Map(nodes.map(({ id, data }) => [id, data.label]));
  const choices = all.outputIds.map((id) => ({ id, label: labels.get(id) ?? id })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const chosen = choices.find(({ id }) => id === outputId) ?? choices[0];
  const reaching = inputsReaching(chosen.id, nodes, edges);
  const own = circuits.find(({ outputIds }) => outputIds.includes(chosen.id))!;
  const inputIds = nodes.filter(({ id }) => reaching.has(id)).sort((a, b) => a.data.label.localeCompare(b.data.label, undefined, { numeric: true })).map(({ id }) => id);
  const shown = inputIds.slice(0, MOST_INPUTS);
  return {
    table: generateTruthTable({ ...own, inputIds: shown, outputIds: [chosen.id] }, nodes, edges),
    choices,
    chosen,
    left: inputIds.length - shown.length,
  };
}
