/**
 * @file supplies.ts
 * @description The one-pin supply symbol (VDD). It holds its wire at a voltage against ground, so it
 * needs no second wire. Symbols with the same name are the same net: they always share one voltage.
 */

import type { DigiNode, NodeData } from '../../types';
import { ANALOG_DEFAULT_DATA } from '../analogDefaults';

/** Node type of the supply symbol, and the name of its one terminal. */
export const SUPPLY = 'vdd';

export const isSupply = (node: Pick<DigiNode, 'type'>): boolean => node.type === SUPPLY;

/** Volts of a supply symbol to ground, or of a voltage source from its minus to its plus side. */
export const supplyVolts = (node: DigiNode): number => node.data.param ?? ANALOG_DEFAULT_DATA.vdd.param!;

/** Name that makes two symbols one net. Case does not matter, as in SPICE. */
export const supplyName = (node: DigiNode): string => node.data.label.trim().toUpperCase() || 'VDD';

/**
 * Give supply symbols with one name one voltage. The first symbol of a name decides, unless one of
 * them was just changed.
 * @param nodes - Canvas nodes
 * @param changed - Symbol that was edited; `decides` when its voltage is the new one for its name
 * @returns The nodes, or the same array when nothing had to change
 */
export function unifySupplies(nodes: DigiNode[], changed?: { id: string; decides: boolean }): DigiNode[] {
  const supplies = nodes.filter(isSupply);
  const first = supplies.filter(({ id }) => id === changed?.id);
  const others = supplies.filter(({ id }) => id !== changed?.id);
  const voltsOf = new Map<string, number>();
  for (const node of changed?.decides ? [...first, ...others] : [...others, ...first]) {
    if (!voltsOf.has(supplyName(node))) voltsOf.set(supplyName(node), supplyVolts(node));
  }
  if (supplies.every((node) => node.data.param === voltsOf.get(supplyName(node)))) return nodes;
  return nodes.map((node) =>
    isSupply(node) ? { ...node, data: { ...node.data, param: voltsOf.get(supplyName(node)) } } : node
  );
}

/**
 * Change a part's own values. A supply passes a new voltage on to the symbols of its name, and
 * takes over the voltage of the name it is given.
 * @param nodes - Canvas nodes
 * @param id - Part to change
 * @param data - Values to set
 * @returns The changed nodes
 */
export function changePart(nodes: DigiNode[], id: string, data: Partial<NodeData>): DigiNode[] {
  const next = nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, ...data } } : node));
  return unifySupplies(next, { id, decides: data.param !== undefined });
}

/**
 * Find supply symbols that share a name but not a voltage, as a circuit from elsewhere can have.
 * @param nodes - Parts to check
 * @returns What is wrong, or undefined
 */
export function supplyConflict(nodes: DigiNode[]): string | undefined {
  const voltsOf = new Map<string, number>();
  for (const node of nodes.filter(isSupply)) {
    const volts = voltsOf.get(supplyName(node));
    if (volts !== undefined && volts !== supplyVolts(node)) {
      return `${supplyName(node)} is given as both ${volts} V and ${supplyVolts(node)} V`;
    }
    voltsOf.set(supplyName(node), supplyVolts(node));
  }
  return undefined;
}
