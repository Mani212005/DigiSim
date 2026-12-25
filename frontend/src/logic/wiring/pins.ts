/**
 * @file pins.ts
 * @description What the end of a wire is attached to: which terminal, and whether that terminal
 * drives the wire, listens to it, or does both. Also defines the junction, the dot that joins wires.
 */

import type { CustomComponentDefinition, DigiNode } from '../../types';
import { findElement } from '../library/personalLibrary';

/** Node type of the dot where wires join. It is one point, not a part. */
export const JUNCTION = 'junction';
/** Width and height of a junction on the canvas; its wires meet in the middle. */
export const JUNCTION_SIZE = 10;

/** Something a wire can end on. */
export interface Pin {
  nodeId: string;
  /** ReactFlow handle id; some parts have one unnamed handle. */
  handle: string | null;
  /** Which kind of ReactFlow handle it is. */
  type: 'source' | 'target';
}

/** 'out' drives the wire, 'in' listens, 'both' is an electrical terminal such as a drain. */
export type PinRole = 'in' | 'out' | 'both';

export const isJunction = (node: Pick<DigiNode, 'type'> | undefined): boolean => node?.type === JUNCTION;

const isGate = (type: string): boolean => type.endsWith('Gate');

/**
 * Work out what a terminal does to its wire.
 * @param node - Part the wire ends on
 * @param pin - The end of the wire
 * @returns The terminal's role
 */
export function pinRole(
  node: DigiNode,
  { handle, type }: Pick<Pin, 'handle' | 'type'>,
  lookupElement: (id: string | undefined) => CustomComponentDefinition | undefined = findElement
): PinRole {
  const part = node.type ?? '';
  if (part === 'input') return 'out';
  if (part === 'output') return 'in';
  if (isGate(part)) return handle === 'a' || handle === 'b' || type === 'target' ? 'in' : 'out';
  if (part === 'customComponent') {
    const pin = lookupElement(node.data.subcircuitRef)?.pins.find(({ id }) => id === terminalOf(handle));
    if (pin?.type === 'BIDIRECTIONAL') return 'both';
    return handle?.startsWith('t:') ? 'in' : 'out';
  }
  return 'both';
}

/** A handle's terminal name, without the side prefix of a stacked source and target pair. */
export const terminalOf = (handle: string | null | undefined): string => (handle ?? '').replace(/^[ts]:/, '');

/**
 * Name the same terminal as the other kind of handle, for parts that stack a source and a
 * target handle on every terminal.
 * @param pin - The end of a wire
 * @param type - The kind of handle needed
 * @returns The handle id, or undefined when the terminal has no such handle
 */
export function handleAs(
  node: DigiNode,
  pin: Pin,
  type: Pin['type'],
  lookupElement: (id: string | undefined) => CustomComponentDefinition | undefined = findElement
): string | null | undefined {
  if (pin.type === type) return pin.handle;
  if (pinRole(node, pin, lookupElement) !== 'both' || !/^[ts]:/.test(pin.handle ?? '')) return undefined;
  return `${type === 'source' ? 's' : 't'}:${terminalOf(pin.handle)}`;
}
