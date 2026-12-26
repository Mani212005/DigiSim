/**
 * @file wireCurrents.ts
 * @description The current in every wire where it is known. The solver gives the current through a
 * part, so a wire that is alone on a terminal of that part carries it. Where wires branch, the split
 * is not known.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { terminalOf } from '../../logic/wiring/pins';

/** Parts with one current, and the two terminals it passes. */
const ENDS: Record<string, [string, string]> = {
  vsource: ['pos', 'neg'],
  resistor: ['a', 'b'],
  potentiometer: ['a', 'b'],
  analogSwitch: ['a', 'b'],
  led: ['anode', 'cathode'],
  nmos: ['d', 's'],
  pmos: ['d', 's'],
};

/** Amperes that leave a part at a terminal, negative when they enter, or undefined when not known. */
function leaving({ type = '', data: { current, voltages = {} } }: DigiNode, terminal: string): number | undefined {
  if (current === undefined) return undefined;
  if (type === 'vdd') return current;
  const ends = ENDS[type];
  if (!ends?.includes(terminal)) return undefined;
  if (type === 'vsource') return terminal === 'pos' ? current : -current;
  // Through every other part it goes from the higher voltage to the lower one.
  const [here, there] = [voltages[terminal], voltages[ends[0] === terminal ? ends[1] : ends[0]]];
  if (current === 0) return 0;
  return here === undefined || there === undefined ? undefined : here < there ? current : -current;
}

/**
 * Find the known currents.
 * @param nodes - Parts with their simulation results
 * @param edges - Wires
 * @returns Amperes from the source to the target of a wire, by its id
 */
export function wireCurrents(nodes: DigiNode[], edges: DigiEdge[]): Map<string, number> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const ends = edges.flatMap(({ id, source, sourceHandle, target, targetHandle }) => [
    { id, node: byId.get(source), terminal: terminalOf(sourceHandle), sign: 1 },
    { id, node: byId.get(target), terminal: terminalOf(targetHandle), sign: -1 },
  ]);
  const keyOf = ({ node, terminal }: (typeof ends)[number]): string => `${node?.id}/${terminal}`;
  const wiresOn = new Map<string, number>();
  ends.forEach((end) => wiresOn.set(keyOf(end), (wiresOn.get(keyOf(end)) ?? 0) + 1));

  const currents = new Map<string, number>();
  for (const end of ends) {
    if (!end.node || currents.has(end.id) || wiresOn.get(keyOf(end)) !== 1) continue;
    const amperes = leaving(end.node, end.terminal);
    if (amperes !== undefined) currents.set(end.id, amperes * end.sign);
  }
  return currents;
}
