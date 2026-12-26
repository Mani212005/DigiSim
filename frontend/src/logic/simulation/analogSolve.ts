/**
 * @file analogSolve.ts
 * @description Finds the voltages and currents of a circuit, without making any up. The equations always
 * give a number, also when the gate of a transistor is connected to nothing that drives it. A real gate
 * can then be at any voltage. So such a circuit is solved with these gates at several voltages, and only
 * what is the same each time is known.
 */

import type { AnalogOutputs, DigiEdge, DigiNode } from '../../types';
import { pinRole, terminalOf } from '../wiring/pins';
import type { Pin } from '../wiring/pins';
import { isSupply, supplyVolts } from '../wiring/supplies';
import { DRIVER, G_MIN, solveOperatingPoint, terminalsOfNode } from './mna';
import type { StartingPoint } from './mna';

type Solution = Map<string, AnalogOutputs>;

/** Where open gates are held, from the lowest to the highest voltage. In the middle both transistors of an inverter conduct. */
const HELD_AT = [0, 0.25, 0.5, 0.75, 1];
/** Differences up to these are rounding or leakage. */
const SAME_VOLTS = 1e-6;
const SAME_AMPS = 1e-9;

const isSame = (a: number | undefined, b: number | undefined, within: number): boolean =>
  a === b || (a !== undefined && b !== undefined && Math.abs(a - b) <= within);

/** Keep of one part what all solutions agree on, and name the rest. */
function agreed(all: AnalogOutputs[]): AnalogOutputs {
  const [first] = all;
  const isKnown = (read: (outputs: AnalogOutputs) => number | undefined, within: number): boolean =>
    all.every((outputs) => isSame(read(outputs), read(first), within));
  const terminals = Array.from(new Set(all.flatMap(({ voltages }) => Object.keys(voltages ?? {}))));
  const unsure = terminals.filter((name) => !isKnown(({ voltages }) => voltages?.[name], SAME_VOLTS));
  const voltages = Object.fromEntries(Object.entries(first.voltages ?? {}).filter(([name]) => !unsure.includes(name)));
  const voltageDrop = isKnown((outputs) => outputs.voltageDrop, SAME_VOLTS) ? first.voltageDrop : undefined;
  if (!isKnown(({ current }) => current, SAME_AMPS)) return { voltages, voltageDrop, cdf: first.cdf, unsure: [...unsure, 'current'] };
  const region = all.every((outputs) => outputs.region === first.region) ? first.region : undefined;
  return { ...first, voltages, voltageDrop, region, unsure };
}

const isTransistor = ({ type }: DigiNode): boolean => type === 'nmos' || type === 'pmos';

/** The ends of a part that current can flow between. Of a transistor that includes one that is off. */
function conducting(node: DigiNode): readonly string[] {
  if (isTransistor(node)) return ['d', 's'];
  return node.type === 'analogSwitch' && !node.data.closed ? [] : terminalsOfNode(node);
}

/** Parts that never drive a wire by themselves. */
const PASSIVE: ReadonlySet<string> = new Set(['nmos', 'pmos', 'resistor', 'potentiometer', 'analogSwitch', 'led', 'port', 'output', 'junction']);

/**
 * Find the transistors with a gate that nothing can drive, whatever the other transistors do.
 * @param nodes - Parts of one circuit, also gates and Inputs
 * @param edges - Wires between parts
 * @returns The transistors, in the order of the canvas
 */
export function undrivenGates(nodes: DigiNode[], edges: DigiEdge[]): DigiNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.has(root)) root = parent.get(root)!;
    if (root !== key) parent.set(key, root);
    return root;
  };
  const join = (a: string, b: string): void => {
    if (find(a) !== find(b)) parent.set(find(a), find(b));
  };
  const DRIVEN = 'driven';
  /** The point that a wire ends on. */
  const endOf = (id: string, handle: string | null, type: Pin['type']): string => {
    const node = byId.get(id);
    if (!node) return id;
    const isDriver = !PASSIVE.has(node.type ?? '') && pinRole(node, { handle, type }) !== 'in';
    return isDriver ? DRIVEN : `${id}/${terminalOf(handle) || terminalsOfNode(node)[0]}`;
  };
  for (const { source, sourceHandle = null, target, targetHandle = null } of edges) {
    join(endOf(source, sourceHandle, 'source'), endOf(target, targetHandle, 'target'));
  }
  for (const node of nodes.filter(({ type }) => PASSIVE.has(type ?? ''))) {
    const [first, ...others] = conducting(node).map((terminal) => `${node.id}/${terminal}`);
    for (const other of others) join(first, other);
  }
  return nodes.filter((node) => isTransistor(node) && find(`${node.id}/g`) !== find(DRIVEN));
}

/** Why it is not known what a transistor does. */
export const undrivenReason = ({ data }: DigiNode): string => `nothing drives the gate of ${data.label}, so it is not known whether it conducts`;

/** The lowest and the highest voltage of the sources, or 0 V. */
function extremes(nodes: DigiNode[]): [number, number] {
  const volts = nodes.map((node) => (node.type === 'hardware' ? 5 : node.type === 'vsource' || node.type === DRIVER || isSupply(node) ? supplyVolts(node) : 0));
  return [Math.min(0, ...volts), Math.max(0, ...volts)];
}

/**
 * Solve one analog circuit for its voltages and currents.
 * @param nodes - Analog parts and boards that are connected
 * @param edges - The wires between them
 * @param seconds - Seconds on screen, for blinking pins
 * @param nearby - For many solves of one circuit with slightly different values: each starts from the
 *   answer before, which is much faster
 * @returns What is known of each part. What depends on a gate that nothing drives is left out
 */
export function solveAnalogIsland(nodes: DigiNode[], edges: DigiEdge[], seconds = 0, nearby: StartingPoint = {}): Solution {
  const [lowest, highest] = extremes(nodes);
  if (lowest === highest) return solveOperatingPoint(nodes, edges, seconds, nearby);

  /** Solve with the open gates held at a voltage. */
  const solveWith = (open: DigiNode[], part: number): Solution => {
    const volts = lowest + part * (highest - lowest);
    const key = [part, ...open.map(({ id }) => id)].join(' ');
    nearby.held ??= new Map();
    const start = nearby.held.get(key) ?? {};
    nearby.held.set(key, start);
    return solveOperatingPoint(
      [...nodes, ...open.map(({ id }) => ({ id: `hold:${id}`, type: DRIVER, position: { x: 0, y: 0 }, data: { label: '', param: volts } }))],
      [...edges, ...open.map(({ id }): DigiEdge => ({ id: `hold:${id}`, source: `hold:${id}`, sourceHandle: 's:out', target: id, targetHandle: 't:g' }))],
      seconds,
      start
    );
  };

  const isOpenIn = (solutions: Solution[], { id }: DigiNode): boolean => solutions.some((solution) => solution.get(id)!.voltages?.g === undefined);
  // The solver ties every wire to ground and to its neighbours with a tiny leak. That is no current of the circuit.
  const leak = 4 * nodes.length * G_MIN * (highest - lowest);
  const withoutLeaks = (outputs: AnalogOutputs): AnalogOutputs => (Math.abs(outputs.current ?? 0) < leak && outputs.current ? { ...outputs, current: 0 } : outputs);

  const undriven = undrivenGates(nodes, edges);
  const known = (open: DigiNode[]): Solution => {
    const all = open.length === 0 ? [solveOperatingPoint(nodes, edges, seconds, nearby)] : HELD_AT.map((part) => solveWith(open, part));
    const solutions = all.filter((solution) => !solution.get(nodes[0].id)!.unsolved);
    // One of several voltages can be out of reach for the solver. The others still show what depends on it.
    if (solutions.length < 2 && open.length > 0) return new Map(nodes.map(({ id }) => [id, { unsolved: all[0].get(id)!.unsolved ?? all[1].get(id)!.unsolved }]));
    if (solutions.length === 0) return all[0];
    // A gate behind a transistor that is off is open as well, which only shows in a solution.
    const more = nodes.filter((node) => isTransistor(node) && !open.includes(node) && isOpenIn(solutions, node));
    if (more.length > 0) return known([...open, ...more]);

    const result: Solution = new Map(nodes.map(({ id }) => [id, withoutLeaks(open.length === 0 ? solutions[0].get(id)! : agreed(solutions.map((solution) => solution.get(id)!)))]));
    for (const node of open) {
      const outputs = result.get(node.id)!;
      delete outputs.voltages?.g;
      outputs.unsure = outputs.unsure?.filter((name) => name !== 'g');
      if (undriven.includes(node)) outputs.undecided = undrivenReason(node);
      else if (outputs.unsure?.length) outputs.undecided = `the gate of ${node.data.label} is cut off there, so it is not known whether it conducts`;
    }
    return result;
  };
  return known(undriven);
}
