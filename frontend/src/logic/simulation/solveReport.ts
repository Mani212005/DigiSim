/**
 * @file solveReport.ts
 * @description Solves a circuit with the canvas solvers and reports the result as plain
 * data for callers outside the browser (the MCP server). It answers in full or not at
 * all: input that is incomplete is an error, and a circuit the solvers cannot model is
 * "not supported" with the reason. No value is ever assumed.
 */

import type { DigiEdge, DigiNode, SolveReport } from '../../types';
import { highVolts } from '../wiring/highVolts';
import { electricalCircuit } from '../wiring/nets';
import { isJunction } from '../wiring/pins';
import { supplyConflict } from '../wiring/supplies';
import { solveAnalogIsland } from './analogSolve';
import { runSimulation } from './digital';
import { needsVoltages, partitionIslands, supplyOf } from './islands';
import type { SimulationIsland } from './islands';
import { terminalsOfNode } from './mna';
import { solveSwitchNets } from './switchLevel';

const TWO_INPUT_GATES = ['andGate', 'orGate', 'nandGate', 'norGate', 'xorGate', 'xnorGate'];
const GATES: ReadonlySet<string> = new Set([...TWO_INPUT_GATES, 'notGate']);
/** Parts the switch-level solver treats as rails and transistors. */
const SWITCH_PARTS: ReadonlySet<string> = new Set(['input', 'output', 'vsource', 'vdd', 'ground', 'nmos', 'pmos']);
const SUPPORTED: ReadonlySet<string> = new Set([
  ...Array.from(GATES),
  ...Array.from(SWITCH_PARTS),
  'resistor',
  'potentiometer',
  'analogSwitch',
  'led',
]);

/** The circuit cannot be modelled; carries the reason. */
class NotSupported extends Error {}

/**
 * Throw when the input is incomplete or contradicts itself.
 * @param condition - What must hold
 * @param message - What to tell the caller otherwise
 */
function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const isGate = (node: DigiNode): boolean => GATES.has(node.type ?? '');

/**
 * Terminal names of a part, inputs first for gates.
 * @param node - Supported part
 * @returns Terminal names
 */
function terminals(node: DigiNode): readonly string[] {
  if (node.type === 'input') return ['out'];
  if (node.type === 'output') return ['a'];
  if (node.type === 'notGate') return ['a', 'out'];
  if (isGate(node)) return ['a', 'b', 'out'];
  return terminalsOfNode(node);
}

/**
 * Check a part's own values.
 * @param node - Part from the caller
 */
function checkPart(node: DigiNode): void {
  const { param, percent, closed, value } = node.data;
  const name = `"${node.id}"`;
  if (node.type === 'vsource' || node.type === 'vdd') {
    check(Number.isFinite(param), `${name} needs its volts in data.param.`);
  } else if (node.type === 'resistor' || node.type === 'potentiometer') {
    check(Number.isFinite(param) && param! > 0, `${name} needs its ohms, above 0, in data.param.`);
  } else if (node.type === 'analogSwitch') {
    check(typeof closed === 'boolean', `${name} needs true or false in data.closed.`);
  } else if (node.type === 'input') {
    check(value === 0 || value === 1, `${name} needs 0 or 1 in data.value.`);
  }
  if (node.type === 'potentiometer') {
    check(Number.isFinite(percent) && percent! >= 0 && percent! <= 100, `${name} needs 0 to 100 in data.percent.`);
  }
}

/**
 * Resolve which terminal a wire end sits on.
 * @param node - Part at this end
 * @param handle - Handle from the wire
 * @param isSource - Whether this is the wire's source end
 * @returns Terminal name
 */
function terminalOf(node: DigiNode, handle: string | null | undefined, isSource: boolean): string {
  const names = terminals(node);
  if (!handle) {
    // Gates, inputs and outputs have one handle on the output side; a NOT has one on each side.
    if (names.length === 1) return names[0];
    if (isGate(node) && isSource) return 'out';
    if (node.type === 'notGate') return 'a';
  }
  const name = (handle ?? '').replace(/^[ts]:/, '');
  check(names.includes(name), `A wire on "${node.id}" must name one of its terminals: ${names.join(', ')}.`);
  return name;
}

/**
 * Whether any part's value differs between two runs.
 * @param before - Parts before a run
 * @param after - The same parts after it
 * @returns True when the values have not settled
 */
const changed = (before: DigiNode[], after: DigiNode[]): boolean =>
  after.some((node, i) => node.data.value !== before[i].data.value);

/**
 * Evaluate an island of logic gates.
 * @param island - Gates, inputs and outputs
 * @returns Logic value per part
 */
function solveGates({ nodes, edges }: SimulationIsland): Record<string, number | string> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const wiresOn = new Map<string, number>();
  const driversOf = new Map<string, string[]>(nodes.map((node) => [node.id, []]));
  const wired = edges.map((edge) => {
    const source = byId.get(edge.source)!;
    const target = byId.get(edge.target)!;
    const into = terminalOf(target, edge.targetHandle, false);
    check(
      terminalOf(source, edge.sourceHandle, true) === 'out' && into !== 'out',
      `The wire from "${source.id}" to "${target.id}" must run from an output to an input.`
    );
    const pin = `${target.id}/${into}`;
    wiresOn.set(pin, (wiresOn.get(pin) ?? 0) + 1);
    driversOf.get(target.id)!.push(source.id);
    return { ...edge, sourceHandle: null, targetHandle: target.type === 'output' ? null : into };
  });
  for (const node of nodes) {
    for (const terminal of terminals(node)) {
      if (terminal === 'out') continue;
      const count = wiresOn.get(`${node.id}/${terminal}`) ?? 0;
      if (count !== 1) throw new NotSupported(`input ${terminal} of "${node.id}" has ${count === 0 ? 'no wire' : `${count} wires`}`);
    }
  }

  // A part whose drivers are never all resolved sits on, or behind, a loop.
  const resolved = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const node of nodes) {
      if (resolved.has(node.id) || !driversOf.get(node.id)!.every((id) => resolved.has(id))) continue;
      resolved.add(node.id);
      grew = true;
    }
  }
  if (resolved.size < nodes.length) {
    throw new NotSupported('the gates form a feedback loop, so the result depends on what happened before');
  }

  // One run stops after a fixed number of passes, which a long chain can exceed.
  let previous: DigiNode[];
  let result = nodes;
  do {
    previous = result;
    result = runSimulation(previous, wired);
  } while (changed(previous, result));
  return Object.fromEntries(result.map(({ id, data }) => [id, data.value as number | string]));
}

/**
 * Evaluate an island of transistors between logic inputs and outputs.
 * @param island - Transistors, rails, inputs and outputs
 * @returns Logic value per input and output
 */
function solveTransistorLogic({ nodes, edges }: SimulationIsland): Record<string, number | string> {
  const solved = solveSwitchNets(nodes, edges, new Map(nodes.map((node) => [node.id, node])));
  return Object.fromEntries(
    nodes
      .filter(({ type }) => type === 'input' || type === 'output')
      .map(({ id }) => [id, solved.get(id) ?? 'Z'])
  );
}

/**
 * Solve a circuit, or say why it cannot be solved.
 * @param canvasNodes - Canvas nodes
 * @param canvasEdges - Canvas edges
 * @returns Voltages, currents and logic values, or the reason there are none
 */
export function solveCircuit(canvasNodes: DigiNode[], canvasEdges: DigiEdge[]): SolveReport {
  try {
    check(!canvasNodes.every(isJunction), 'The circuit has no parts.');
    const byId = new Map(canvasNodes.map((node) => [node.id, node]));
    check(byId.size === canvasNodes.length, 'Two parts have the same id.');
    for (const { source, target } of canvasEdges) {
      check(byId.has(source) && byId.has(target), `A wire joins "${source}" and "${target}", but one of them does not exist.`);
    }
    const { nodes, edges } = electricalCircuit(canvasNodes, canvasEdges);
    for (const node of nodes) {
      if (!SUPPORTED.has(node.type ?? '')) {
        throw new NotSupported(`"${node.id}" is a ${node.type ?? 'part without a type'}, which DigiSim cannot simulate`);
      }
      checkPart(node);
    }
    const conflict = supplyConflict(nodes);
    check(!conflict, `${conflict}. Supplies with one name are one net.`);
    for (const { source, target, sourceHandle, targetHandle } of edges) {
      terminalOf(byId.get(source)!, sourceHandle, true);
      terminalOf(byId.get(target)!, targetHandle, false);
    }

    const logic: Record<string, number | string> = {};
    const voltages: Record<string, Record<string, number>> = {};
    const currents: Record<string, number> = {};
    const warnings: string[] = [];
    for (const island of partitionIslands(nodes, edges)) {
      if (island.kind === 'analog') {
        for (const { id, type, data } of island.nodes) {
          if (type !== 'nmos' && type !== 'pmos') continue;
          const sized = data.techNode && Number.isFinite(data.width) && Number.isFinite(data.length);
          check(Boolean(sized), `"${id}" needs data.techNode, data.width and data.length (microns) for its current.`);
        }
        solveAnalogIsland(island.nodes, island.edges).forEach((out, id) => {
          if (out.unsolved) throw new NotSupported(out.unsolved);
          voltages[id] = out.voltages ?? {};
          if (out.current !== undefined && !['ground', 'output'].includes(byId.get(id)!.type!)) currents[id] = out.current;
          if (out.undecided) warnings.push(`${id}: ${out.undecided}`);
          if (out.simWarning) warnings.push(`${id}: ${out.simWarning}`);
        });
      } else if (island.nodes.every((node) => isGate(node) || node.type === 'input' || node.type === 'output')) {
        Object.assign(logic, solveGates(island));
      } else if (island.nodes.every(({ type }) => SWITCH_PARTS.has(type ?? '')) && !needsVoltages(island.nodes, supplyOf(island.nodes, highVolts(nodes)))) {
        Object.assign(logic, solveTransistorLogic(island));
      } else {
        throw new NotSupported('gates, transistors and analog parts are wired together, and DigiSim solves logic and analog circuits separately');
      }
    }
    return {
      status: 'ok',
      ...(Object.keys(logic).length > 0 && { logic_values: logic }),
      ...(Object.keys(voltages).length > 0 && { terminal_voltages: voltages, currents }),
      ...(warnings.length > 0 && { warnings }),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return error instanceof NotSupported ? { status: 'not_supported', reason: message } : { status: 'error', error: message };
  }
}
