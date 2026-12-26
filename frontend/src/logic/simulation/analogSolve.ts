/**
 * @file analogSolve.ts
 * @description Finds the voltages and currents of a circuit, without making any up. The equations always
 * give a number, also when the gate of a transistor is connected to nothing that drives it. A real gate
 * can then be at any voltage. So such a circuit is solved with these gates at several voltages, and only
 * what is the same each time is known.
 */

import type { AnalogOutputs, DigiEdge, DigiNode } from '../../types';
import { terminalOf } from '../wiring/pins';
import { isSupply, supplyVolts } from '../wiring/supplies';
import { DRIVER, solveOperatingPoint, terminalsOfNode } from './mna';
import type { StartingPoint } from './mna';

type Solution = Map<string, AnalogOutputs>;

/** Where open gates are held, from the lowest to the highest voltage. In the middle both transistors of an inverter conduct. */
const HELD_AT = [0, 0.25, 0.5, 0.75, 1];
/** Differences up to these are rounding or leakage. */
const SAME_VOLTS = 1e-6;
const SAME_AMPS = 1e-9;

const isSame = (a: number | undefined, b: number | undefined, within: number): boolean =>
  a === b || (a !== undefined && b !== undefined && Math.abs(a - b) <= within);

/** Keep of one part what two solutions agree on. */
function agreed(a: AnalogOutputs, b: AnalogOutputs): AnalogOutputs {
  const voltages = Object.fromEntries(
    Object.entries(a.voltages ?? {}).filter(([terminal, volts]) => isSame(volts, b.voltages?.[terminal], SAME_VOLTS))
  );
  const isSameDrop = isSame(a.voltageDrop, b.voltageDrop, SAME_VOLTS);
  return isSame(a.current, b.current, SAME_AMPS)
    ? { ...a, voltages, voltageDrop: isSameDrop ? a.voltageDrop : undefined, region: a.region === b.region ? a.region : undefined }
    : { voltages, voltageDrop: isSameDrop ? a.voltageDrop : undefined, cdf: a.cdf };
}

const isTransistor = ({ type }: DigiNode): boolean => type === 'nmos' || type === 'pmos';

/** The ends of a part that current can flow between. Of a transistor that includes one that is off. */
function conducting(node: DigiNode): readonly string[] {
  if (isTransistor(node)) return ['d', 's'];
  return node.type === 'analogSwitch' && !node.data.closed ? [] : terminalsOfNode(node);
}

/** The transistors with a gate that no source can reach, whatever the other transistors do. */
function withoutDrive(nodes: DigiNode[], edges: DigiEdge[]): DigiNode[] {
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
  const keyOf = (id: string, handle?: string | null): string => {
    const node = byId.get(id);
    return `${id}/${terminalOf(handle) || (node && terminalsOfNode(node)[0])}`;
  };
  const DRIVEN = 'driven';
  for (const { source, sourceHandle, target, targetHandle } of edges) join(keyOf(source, sourceHandle), keyOf(target, targetHandle));
  for (const node of nodes) {
    const drives = node.type === 'vsource' || node.type === 'ground' || node.type === 'hardware' || node.type === DRIVER || isSupply(node);
    const [first, ...others] = conducting(node).map((terminal) => `${node.id}/${terminal}`);
    if (first === undefined) continue;
    for (const other of others) join(first, other);
    if (drives) join(first, DRIVEN);
  }
  return nodes.filter((node) => isTransistor(node) && find(`${node.id}/g`) !== find(DRIVEN));
}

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
  const known = (open: DigiNode[]): Solution => {
    const all = open.length === 0 ? [solveOperatingPoint(nodes, edges, seconds, nearby)] : HELD_AT.map((part) => solveWith(open, part));
    const solutions = all.filter((solution) => !solution.get(nodes[0].id)!.unsolved);
    // One of several voltages can be out of reach for the solver. The others still show what depends on it.
    if (solutions.length < 2 && open.length > 0) return new Map(nodes.map(({ id }) => [id, { unsolved: all[0].get(id)!.unsolved ?? all[1].get(id)!.unsolved }]));
    if (solutions.length === 0) return all[0];
    // A gate behind a transistor that is off is open as well, which only shows in a solution.
    const more = nodes.filter((node) => isTransistor(node) && !open.includes(node) && isOpenIn(solutions, node));
    if (more.length > 0) return known([...open, ...more]);
    if (open.length === 0) return solutions[0];

    const result: Solution = new Map(nodes.map(({ id }) => [id, solutions.map((solution) => solution.get(id)!).reduce(agreed)]));
    for (const { id, data } of open) {
      const outputs = result.get(id)!;
      delete outputs.voltages?.g;
      const isSettled = (name: string): boolean =>
        solutions.every((solution) => isSame(solution.get(id)!.voltages?.[name], solutions[0].get(id)!.voltages?.[name], SAME_VOLTS));
      if (outputs.current === undefined || !isSettled('d') || !isSettled('s')) {
        outputs.undecided = `nothing drives the gate of ${data.label}, so it is not known whether it conducts`;
      }
    }
    return result;
  };
  return known(withoutDrive(nodes, edges));
}
