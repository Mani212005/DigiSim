/**
 * @file readings.ts
 * @description What the simulation says about one pin, in a form that cannot be mistaken: a logic
 * level, a voltage, or that it is not known and why. Also solves a circuit for chosen inputs
 * without changing it.
 */

import type { DigiEdge, DigiNode, ProjectState, Reading } from '../../types';
import { electricalEdges, findNets } from '../wiring/nets';
import { isJunction, pinRole, terminalOf } from '../wiring/pins';
import type { Pin } from '../wiring/pins';
import { isLogic, openElements } from '../library/elements';
import { getElementLookup } from '../library/personalLibrary';
import { forgetState, levelAt } from './digital';
import { createSimulationSession, readingsDiffer } from './index';
import { terminalsOfNode } from './mna';
import { normalizeTerminal, solveSwitchNets } from './switchLevel';

type UnknownReason = Extract<Reading, { kind: 'unknown' }>['why'];

const unknown = (why: UnknownReason): Reading => ({ kind: 'unknown', why });

/**
 * Read a pin of a simulated part.
 * @param node - Part with its simulation results
 * @param handle - Handle id of the pin; not needed for an Input, an Output or the output of a gate
 * @returns The reading
 */
export function readPin(node: DigiNode, handle?: string | null): Reading {
  const { voltages, notSimulated } = node.data;
  if (notSimulated) return unknown('notSimulated');
  if (voltages) {
    const volts = voltages[terminalOf(handle) || terminalsOfNode(node)[0]];
    if (volts !== undefined) return { kind: 'voltage', volts };
    if (node.type !== 'customComponent') return unknown('floating');
  }
  // Transistors have no level of their own, only their wires do.
  if (node.type === 'nmos' || node.type === 'pmos') return unknown('notSimulated');
  return readLevel(levelAt(node, handle));
}

const readLevel = (level: number | string): Reading =>
  level === 0 || level === 1 ? { kind: 'level', level } : unknown(level === 'Z' ? 'floating' : 'undefined');

/**
 * Everything that is on the same wire as a pin.
 * @param edges - Canvas wires
 * @param nodes - Canvas parts
 * @param pin - A pin, or a junction with handle null
 * @returns The pins and junctions, at least the given one
 */
export function pinsOnWire(nodes: DigiNode[], edges: DigiEdge[], { nodeId, handle }: Omit<Pin, 'type'>): Omit<Pin, 'type'>[] {
  const isIt = (pin: Pin): boolean => pin.nodeId === nodeId && terminalOf(pin.handle) === terminalOf(handle);
  const net = findNets(nodes, edges).find(({ pins, junctions }) => junctions.includes(nodeId) || pins.some(isIt));
  return net ? [...net.pins, ...net.junctions.map((id) => ({ nodeId: id, handle: null }))] : [{ nodeId, handle }];
}

/** Everything on one wire, from pinsOnWire() or a net of findNets(). */
type Ends = readonly Omit<Pin, 'type'>[];

/** How much a reading of an end says about its wire: a voltage most, and that nothing is known least. */
const weightOf = (reading: Reading): number =>
  reading.kind === 'voltage' ? 5 : reading.kind === 'level' ? 4 : { undefined: 3, floating: 2, notSimulated: 1 }[reading.why];

/**
 * Get ready to read the wires of a circuit. Reading many of them with one reader looks through the
 * circuit only once.
 *
 * Only what can drive a wire counts, and an Output, which shows its own wire: the input of a gate has
 * no level of its own. Two that drive different levels fight, so then the wire has no single level.
 * @param nodes - Parts with their simulation results
 * @param edges - Canvas wires
 * @returns Reads one wire
 */
export function wireReader(nodes: DigiNode[], edges: DigiEdge[]): (ends: Ends) => Reading {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const lookup = getElementLookup();
  let switchLevels: ReturnType<typeof solveSwitchNets> | undefined;
  /** Level of a wire on a transistor among gates, which only the switch-level solver knows. */
  const switchLevel = ({ nodeId, handle }: Ends[number]): Reading => {
    switchLevels ??= solveSwitchNets(nodes, electricalEdges(nodes, edges), byId);
    return readLevel(switchLevels.get(`${nodeId}/${normalizeTerminal(handle)}`) ?? 'Z');
  };

  return (ends) => {
    const readings: Reading[] = [];
    /** What drives the wire: levels, and an 'undefined' that spoils them. */
    const driven: Reading[] = [];
    let transistor: Ends[number] | undefined;
    for (const end of ends) {
      const node = byId.get(end.nodeId);
      if (!node) continue;
      if (isJunction(node)) {
        readings.push(readLevel((node.data.value as number | string | undefined) ?? 'Z'));
        continue;
      }
      const role = pinRole(node, { handle: end.handle, type: 'source' }, lookup);
      if (role === 'in' && node.type !== 'output') continue;
      const reading = readPin(node, end.handle);
      readings.push(reading);
      if (reading.kind === 'level' ? role !== 'in' : role === 'out') driven.push(reading);
      if ((node.type === 'nmos' || node.type === 'pmos') && !node.data.voltages && !node.data.notSimulated) transistor ??= end;
    }
    if (transistor && !readings.some(({ kind }) => kind === 'voltage')) {
      const reading = switchLevel(transistor);
      readings.push(reading);
      driven.push(reading);
    }
    const best = readings.sort((a, b) => weightOf(b) - weightOf(a))[0] ?? unknown('floating');
    const levels = driven.filter((reading) => reading.kind === 'level' || (reading.kind === 'unknown' && reading.why === 'undefined'));
    const isFight = best.kind === 'level' && levels.some((reading) => !isSameReading(reading, levels[0]));
    return isFight ? unknown('undefined') : best;
  };
}

/**
 * Read a single wire.
 * @param nodes - Parts with their simulation results
 * @param edges - Canvas wires
 * @param ends - Everything on the wire
 * @returns What it carries
 */
export const readWire = (nodes: DigiNode[], edges: DigiEdge[], ends: Ends): Reading => wireReader(nodes, edges)(ends);

const REASONS: Record<UnknownReason, [string, string]> = {
  floating: ['Z', 'Floating: nothing drives it'],
  undefined: ['X', 'Undefined: it has no single answer'],
  notSimulated: ['?', 'Not simulated: DigiSim has no model for this part of the circuit'],
};

/**
 * Put a reading into words.
 * @param reading - Reading of a pin
 * @returns A short text for a table, and a sentence when the short text needs one
 */
export function describeReading(reading: Reading): { text: string; explanation?: string } {
  if (reading.kind === 'level') return { text: `${reading.level}` };
  if (reading.kind === 'voltage') return { text: `${reading.volts.toFixed(2)} V` };
  const [text, explanation] = REASONS[reading.why];
  return { text, explanation };
}

/** Whether two readings say the same. */
export const isSameReading = (a: Reading, b: Reading): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether a run still changed something. */
const isUnsettled = (before: DigiNode[], after: DigiNode[]): boolean =>
  after.some((node, nth) => readingsDiffer(before[nth].data, node.data));

/** Runs until nothing changes any more. A long chain of gates can need more than one. */
const MAX_RUNS = 20;

/**
 * Solve a circuit for chosen inputs. The circuit that is passed in stays as it is.
 *
 * What a latch happens to hold now does not count: an output that depends on what came before is
 * 'undefined'.
 * @param circuit - Circuit on the canvas
 * @param inputs - Level per id of an Input; the others keep the level they have
 * @returns Reading per id of an Output
 */
export function solveFor(circuit: ProjectState, inputs: ReadonlyMap<string, 0 | 1>): Map<string, Reading> {
  const driven = circuit.nodes.map((node) =>
    node.type === 'input' && inputs.has(node.id) ? { ...node, data: { ...node.data, value: inputs.get(node.id) } } : node
  );
  const { edges, nodes } = openElements({ ...circuit, nodes: driven }, (element) => !isLogic(element));
  const solve = createSimulationSession();
  let before = forgetState(nodes);
  let solved = solve(before, edges);
  for (let run = 1; run < MAX_RUNS && isUnsettled(before, solved); run++) {
    before = solved;
    solved = solve(before, edges);
  }
  const byId = new Map(solved.map((node) => [node.id, node]));
  return new Map(circuit.nodes.filter(({ type }) => type === 'output').map(({ id }) => [id, readPin(byId.get(id)!)]));
}
