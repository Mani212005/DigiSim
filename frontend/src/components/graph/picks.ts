/**
 * @file picks.ts
 * @description What the user picks for the graph besides the Inputs, Outputs and clocks: the voltage
 * of a wire, or the current through a part. Finds what a click means, and names it.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { MAX_WATCHED } from '../../logic/simulation/signalHistory';
import type { Watched } from '../../logic/simulation/signalHistory';
import { findNets } from '../../logic/wiring/nets';
import { terminalOf } from '../../logic/wiring/pins';
import type { Pin } from '../../logic/wiring/pins';

/** The canvas. */
interface Circuit {
  nodes: DigiNode[];
  edges: DigiEdge[];
}

/** These already have a line of their own. */
const HAS_LINE: ReadonlySet<string> = new Set(['input', 'output', 'clockSource', 'clock']);
/** A wire is named after the first of these on it: a supply says best what it carries. */
const NAMED_FIRST = ['vdd', 'vsource', 'hardware'];
/** Lines to start with. More at once say nothing. */
const START_LINES = 8;

const ONE_PIN: ReadonlySet<string> = new Set(['vdd', 'ground', 'port']);
const PIN_WORDS: Record<string, string> = { pos: '+', neg: '-' };
const TRANSISTOR_WORDS: Record<string, string> = { g: 'gate', d: 'drain', s: 'source' };
const BIPOLAR_WORDS: Record<string, string> = { b: 'base', c: 'collector', e: 'emitter' };
const WORDS_BY_TYPE: Record<string, Record<string, string>> = {
  nmos: { ...TRANSISTOR_WORDS, b: 'bulk' },
  pmos: { ...TRANSISTOR_WORDS, b: 'bulk' },
  bjtNpn: BIPOLAR_WORDS,
  bjtPnp: BIPOLAR_WORDS,
};

const isSamePin = (a: Pin, nodeId: string, handle: string | null): boolean => a.nodeId === nodeId && terminalOf(a.handle) === terminalOf(handle);

/** The name of a pick, such as "M1 drain". */
export function pickName({ what }: Pick<Watched, 'what'>, { type = '', data }: DigiNode): string {
  if (what === 'current') return `${data.label} current`;
  const terminal = terminalOf(what.handle);
  if (ONE_PIN.has(type) || !terminal) return data.label;
  return `${data.label} ${WORDS_BY_TYPE[type]?.[terminal] ?? PIN_WORDS[terminal] ?? terminal}`;
}

const pick = (node: DigiNode, what: Watched['what']): Watched => ({
  id: what === 'current' ? `current ${node.id}` : `wire ${node.id}/${terminalOf(what.handle)}`,
  label: pickName({ what }, node),
  nodeId: node.id,
  what,
});

/** The current through a part. */
export const pickCurrent = (node: DigiNode): Watched => pick(node, 'current');

/**
 * What a click on a wire, a dot or a pin asks for.
 * @param target - Id of the wire, or the pin
 * @param circuit - The canvas
 * @param picks - What was picked before
 * @returns The line that already shows it, or a new pick; neither for a loose dot
 */
export function pickAt(target: string | Pick<Pin, 'nodeId' | 'handle'>, { nodes, edges }: Circuit, picks: readonly Watched[]): { shownBy?: string; add?: Watched } {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const typeOf = ({ nodeId }: { nodeId: string }): string => byId.get(nodeId)?.type ?? '';
  const net = findNets(nodes, edges).find((one) =>
    typeof target === 'string'
      ? one.edges.some(({ id }) => id === target)
      : one.junctions.includes(target.nodeId) || one.pins.some((pin) => isSamePin(pin, target.nodeId, target.handle))
  );
  const loose = typeof target === 'string' || typeOf(target) === 'junction' ? [] : [target];
  const pins: Pick<Pin, 'nodeId' | 'handle'>[] = net?.pins ?? loose;

  // The other end of a clock is its ground.
  const own = pins.find((pin) => HAS_LINE.has(typeOf(pin)) && terminalOf(pin.handle) !== 'gnd');
  if (own) return { shownBy: own.nodeId };
  const known = picks.find(({ nodeId, what }) => what !== 'current' && pins.some((pin) => isSamePin(pin as Pin, nodeId, what.handle)));
  if (known) return { shownBy: known.id };

  const rank = (pin: { nodeId: string }): number => (NAMED_FIRST.includes(typeOf(pin)) ? NAMED_FIRST.indexOf(typeOf(pin)) : NAMED_FIRST.length);
  const [naming] = [...pins].sort((a, b) => rank(a) - rank(b));
  const node = naming && byId.get(naming.nodeId);
  return node ? { add: pick(node, { handle: naming.handle }) } : {};
}

/**
 * A start for a circuit without Inputs and Outputs: the voltage of every wire that is not ground,
 * then the current of every source.
 */
export function pickEverything(circuit: Circuit): Watched[] {
  const byId = new Map(circuit.nodes.map((node) => [node.id, node]));
  const currents = circuit.nodes.filter(({ type, data }) => type === 'vsource' && data.current !== undefined).map(pickCurrent);
  const voltages: Watched[] = [];
  for (const { pins, edges } of findNets(circuit.nodes, circuit.edges)) {
    if (pins.some(({ nodeId }) => byId.get(nodeId)?.type === 'ground')) continue;
    const { add } = pickAt(edges[0].id, circuit, voltages);
    if (add) voltages.push(add);
  }
  const lines = Math.min(START_LINES, MAX_WATCHED);
  return [...voltages.slice(0, Math.max(1, lines - currents.length)), ...currents].slice(0, lines);
}
