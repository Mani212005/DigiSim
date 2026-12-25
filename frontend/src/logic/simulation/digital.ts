/**
 * @file digital.ts
 * @description Digital circuit evaluation - Relaxation algorithm propagates 0/1/Z/X
 * logic values gate-by-gate until stable, resolving feedback loops and latches.
 * Runs the user's own elements as units that keep their state, and
 * switch-level CMOS transistor networks (NMOS/PMOS + supplies) so hand-wired
 * transistor gates simulate to the correct truth table.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode, ElementMemory } from '../../types';
import { ELEMENT, innerId, isLogic, openElements, pinNode, pinNodes } from '../library/elements';
import { findElement, perLibrary } from '../library/personalLibrary';
import { evaluateGate } from './evaluateGate';
import { electricalEdges, findNets } from '../wiring/nets';
import { isJunction, pinRole, terminalOf } from '../wiring/pins';
import type { Pin } from '../wiring/pins';
import { supplyVolts } from '../wiring/supplies';
import { normalizeTerminal, solveSwitchNets } from './switchLevel';
import type { SwitchValue } from './switchLevel';

export type SimulateCircuit = (
  currentNodes: DigiNode[],
  currentEdges: DigiEdge[],
  timeSeconds?: number
) => DigiNode[];

type Level = number | string;
type Nets = Map<string, SwitchValue>;
/** What an element puts on its output pins, and its state afterwards. */
interface ElementResult {
  outputs: Record<string, Level>;
  memory?: ElementMemory;
}

const NO_EDGES: readonly DigiEdge[] = [];
/** Enough to settle combinational loops and latches. */
const MAX_PASSES = 50;
/** Parts whose level is set from outside, or by the transistor solver, and not computed from inputs. */
const NOT_COMPUTED: ReadonlySet<string> = new Set([
  ...['input', 'clock', 'clockSource', 'vsource', 'vdd', 'ground', 'nmos', 'pmos', 'port', 'junction'],
  ...['resistor', 'potentiometer', 'analogSwitch'],
]);
/** Parts whose terminals are at a voltage that no logic solver knows. */
const NO_LEVEL: ReadonlySet<string> = new Set(['resistor', 'potentiometer', 'analogSwitch', 'led', 'hardware']);
/** Parts whose terminals take the level of their net from the transistor solver. */
const ON_NETS: ReadonlySet<string> = new Set(['nmos', 'pmos', 'port']);

const isGate = (node: DigiNode): boolean => node.type?.endsWith('Gate') ?? false;

/** Results of elements for the same inputs. Circuits with many copies run each one many times. */
const resultsOf = perLibrary(() => new Map<string, ElementResult>(), new Map());
const MAX_RESULTS = 2000;

/** Whether an element holds a clock, directly or nested. */
const usesClock: (element: CustomComponentDefinition) => boolean = perLibrary(
  ({ subcircuit }) =>
    subcircuit.nodes.some(({ type, data }) => {
      const inner = type === ELEMENT ? findElement(data.subcircuitRef) : undefined;
      return inner ? usesClock(inner) : type === 'clock' || type === 'clockSource';
    }),
  false
);

/** Whether an element has state: something inside listens, over any path, to its own output. */
const hasMemory: (element: CustomComponentDefinition) => boolean = perLibrary(({ subcircuit: { nodes, edges } }) => {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const listeners = new Map<string, string[]>(nodes.map(({ id }) => [id, []]));
  for (const { source, sourceHandle, target, targetHandle } of electricalEdges(nodes, edges)) {
    listeners.get(source)?.push(target);
    const ends = [byId.get(source), byId.get(target)];
    const isBothWays =
      ends[0] && ends[1] &&
      pinRole(ends[0], { handle: sourceHandle ?? null, type: 'source' }) === 'both' &&
      pinRole(ends[1], { handle: targetHandle ?? null, type: 'target' }) === 'both';
    if (isBothWays) listeners.get(target)?.push(source);
  }
  return nodes.some((node) => {
    const inner = node.type === ELEMENT ? findElement(node.data.subcircuitRef) : undefined;
    if (inner && hasMemory(inner)) return true;
    if (!inner && !isGate(node)) return false;
    const reached = new Set<string>();
    const pending = [...listeners.get(node.id)!];
    while (pending.length > 0) {
      const id = pending.pop()!;
      if (id === node.id) return true;
      if (reached.has(id)) continue;
      reached.add(id);
      pending.push(...(listeners.get(id) ?? []));
    }
    return false;
  });
}, false);

/**
 * Level of a wire with several drivers. Two that disagree fight, and neither wins.
 * @param levels - Level of each driver
 * @returns The common level, 'X' for a conflict, or 'Z' without a driver
 */
const joinLevels = (levels: Level[]): Level => {
  const driven = Array.from(new Set(levels.filter((level) => level !== 'Z')));
  return driven.length === 0 ? 'Z' : driven.length === 1 ? driven[0] : 'X';
};

/** Level a part puts on one of its outputs. */
export const levelAt = (node: DigiNode, handle: string | null | undefined): Level => {
  if (node.type === 'vdd') return supplyVolts(node) > 0 ? 1 : 0;
  if (node.type === 'vsource') return terminalOf(handle) === 'neg' ? 0 : 1;
  if (node.type === 'ground') return 0;
  if (NO_LEVEL.has(node.type ?? '')) return 'X';
  const { value } = node.data;
  if (typeof value === 'object' && value !== null) return value[terminalOf(handle)] ?? 'Z';
  return value ?? 'Z';
};

/**
 * Simulate circuit logic values across nodes and edges using relaxation evaluation.
 * @param currentNodes - Array of circuit nodes to evaluate
 * @param currentEdges - Array of circuit edges defining connections
 * @param timeSeconds - Simulation elapsed time in seconds
 * @returns Array of evaluated nodes with updated states
 */
export const runSimulation: SimulateCircuit = (currentNodes, currentEdges, timeSeconds = 0) =>
  runCircuit(currentNodes, currentEdges, timeSeconds, []);

/**
 * Run a circuit, with the elements that are not plain logic opened up into their parts.
 * @param nodes - Parts
 * @param edges - Wires
 * @param timeSeconds - Simulation time
 * @param inside - Ids of the elements around this circuit, against one that contains itself
 * @returns The parts with their new levels, in the same order
 */
function runCircuit(nodes: DigiNode[], edges: DigiEdge[], timeSeconds: number, inside: string[]): DigiNode[] {
  const opened = openElements({ nodes, edges }, (element) => !isLogic(element), inside);
  const result = settle(opened.nodes, opened.edges, timeSeconds, inside);
  if (opened.ownerOf.size === 0) return result;
  const byId = new Map(result.map((node) => [node.id, node]));
  return nodes.map((node) => {
    const same = byId.get(node.id);
    if (same) return same;
    const pins = findElement(node.data.subcircuitRef)?.pins ?? [];
    const value = Object.fromEntries(pins.map(({ id }) => [id, (byId.get(innerId(node.id, id))?.data.value as Level) ?? 'Z']));
    return isSame(value, node.data.value) ? node : { ...node, data: { ...node.data, value } };
  });
}

/**
 * Run one element for the levels on its pins.
 * @param node - Placed element
 * @param levels - Level per wired pin
 * @param timeSeconds - Simulation time
 * @param inside - Ids of the elements around it
 * @returns Its outputs and new state; nothing when this browser does not have the element
 */
function runElement(node: DigiNode, levels: Map<string, Level>, timeSeconds: number, inside: string[]): ElementResult {
  const element = findElement(node.data.subcircuitRef);
  if (!element) return { outputs: {} };
  if (inside.includes(element.id)) return { outputs: (node.data.value as Record<string, Level>) || {} };

  const memory = hasMemory(element) ? node.data.memory ?? {} : undefined;
  const key = JSON.stringify([inside, usesClock(element) ? timeSeconds : null, Array.from(levels), memory]);
  const results = resultsOf(element);
  const known = results.get(key);
  if (known) return known;

  /** Symbols of the pins, turned into inputs that carry the level from outside. */
  const driven = new Map<string, DigiNode>();
  for (const { id, type } of element.pins) {
    if (type === 'OUTPUT') continue;
    for (const symbol of pinNodes(element, id)) {
      // An open input floats. An open supply or ground pin keeps the symbol that was drawn.
      const level = levels.get(id) ?? (symbol.type === 'input' ? 'Z' : undefined);
      if (level !== undefined) driven.set(symbol.id, { ...symbol, type: 'input', data: { ...symbol.data, value: level } });
    }
  }
  const contents = element.subcircuit.nodes.map((part) => {
    const kept = memory?.[part.id];
    return driven.get(part.id) ?? (kept ? { ...part, data: { ...part.data, ...kept } } : part);
  });
  const after = new Map(
    runCircuit(contents, element.subcircuit.edges, timeSeconds, [...inside, element.id]).map((part) => [part.id, part])
  );

  const outputs: ElementResult['outputs'] = {};
  for (const { id, type } of element.pins) {
    const symbol = type === 'OUTPUT' ? pinNode(element, id) : undefined;
    if (type === 'OUTPUT') outputs[id] = (symbol && (after.get(symbol.id)?.data.value as Level)) ?? 'Z';
  }
  const result: ElementResult = { outputs };
  if (memory) result.memory = memoryOf(Array.from(after.values()));
  if (results.size >= MAX_RESULTS) results.clear();
  results.set(key, result);
  return result;
}

/**
 * Make every gate and latch start from an unknown level, so that a result cannot depend on what was
 * there before.
 * @param nodes - Parts
 * @param inside - Ids of the elements around them, against one that contains itself
 * @returns The parts without their state
 */
export function forgetState(nodes: DigiNode[], inside: string[] = []): DigiNode[] {
  return nodes.map((node) => {
    if (isGate(node)) return { ...node, data: { ...node.data, value: 'X' } };
    const element = node.type === ELEMENT ? findElement(node.data.subcircuitRef) : undefined;
    if (!element || inside.includes(element.id)) return node;
    const contents = forgetState(element.subcircuit.nodes, [...inside, element.id]);
    return { ...node, data: { ...node.data, value: {}, memory: memoryOf(contents) } };
  });
}

/** The state of an element: what its gates and inner elements hold. */
const memoryOf = (contents: DigiNode[]): ElementMemory =>
  Object.fromEntries(
    contents
      .filter((part) => isGate(part) || part.type === ELEMENT)
      .map(({ id, data }) => [id, { value: data.value, ...(data.memory && { memory: data.memory }) }])
  );

/** Whether two sets of outputs, or two states, are the same. */
const isSame = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Pass levels from part to part until nothing changes any more.
 * @param currentNodes - Parts
 * @param currentEdges - Wires
 * @param timeSeconds - Simulation time
 * @param inside - Ids of the elements around this circuit
 * @returns Copies of the parts with their levels
 */
function settle(currentNodes: DigiNode[], currentEdges: DigiEdge[], timeSeconds: number, inside: string[]): DigiNode[] {
  const newNodes: DigiNode[] = currentNodes.map((node) => ({ ...node, data: { ...node.data } }));
  const nodeMap = new Map<string, DigiNode>(newNodes.map((node) => [node.id, node]));

  // Index incoming edges once per run (O(E)) instead of rescanning every edge
  // for every node on every relaxation pass. Each list keeps edge order and is
  // sorted by handle name ('a', 'b', 'c', ...) or index.
  const wires = electricalEdges(currentNodes, currentEdges);
  const incomingByTarget = new Map<string, DigiEdge[]>();
  for (const edge of wires) {
    const list = incomingByTarget.get(edge.target);
    if (list) list.push(edge);
    else incomingByTarget.set(edge.target, [edge]);
  }
  incomingByTarget.forEach((list) => {
    list.sort((e1, e2) => (e1.targetHandle || '').localeCompare(e2.targetHandle || ''));
  });

  // Initialize clock nodes (legacy 'clock' and current 'clockSource').
  for (const node of newNodes) {
    if (node.type === 'clock' || node.type === 'clockSource') {
      const freq = Number(node.data.param) || 1;
      const period = 1 / freq;
      node.data.value = (timeSeconds % period) < (period / 2) ? 1 : 0;
    }
  }

  /** Level on a part's terminal: what it drives, or for a transistor the level of the net. */
  const levelFrom = (nets: Nets, nodeId: string, handle: string | null | undefined): Level => {
    const node = nodeMap.get(nodeId);
    if (!node) return 'Z';
    return ON_NETS.has(node.type ?? '') ? nets.get(`${nodeId}/${normalizeTerminal(handle)}`) ?? 'Z' : levelAt(node, handle);
  };

  /** Compute gates, elements and outputs from their inputs, over and over, until all agree. */
  const relax = (nets: Nets): void => {
    let changed = true;
    for (let pass = 0; changed && pass < MAX_PASSES; pass++) {
      changed = false;
      for (const node of newNodes) {
        if (NOT_COMPUTED.has(node.type ?? '')) continue;
        const incomingEdges = incomingByTarget.get(node.id) ?? NO_EDGES;

        // One level per input pin. Wires without a pin name each count as their own input.
        const levelsByPin = new Map<string | DigiEdge, Level[]>();
        for (const edge of incomingEdges) {
          const pin = node.type === 'output' ? '' : edge.targetHandle ?? edge;
          levelsByPin.set(pin, [...(levelsByPin.get(pin) ?? []), levelFrom(nets, edge.source, edge.sourceHandle)]);
        }

        if (node.type === ELEMENT) {
          const levels = new Map<string, Level>();
          levelsByPin.forEach((all, pin) => {
            if (typeof pin === 'string') levels.set(terminalOf(pin), joinLevels(all));
          });
          const { outputs, memory } = runElement(node, levels, timeSeconds, inside);
          if (isSame(outputs, node.data.value) && isSame(memory, node.data.memory)) continue;
          node.data.value = outputs;
          if (memory) node.data.memory = memory;
          changed = true;
          continue;
        }

        // Input port indicators for the gate symbols
        const levelOn = (edge: DigiEdge | undefined): 0 | 1 =>
          edge && levelFrom(nets, edge.source, edge.sourceHandle) === 1 ? 1 : 0;
        const a = levelOn(incomingEdges.find((e) => e.targetHandle === 'a') || incomingEdges[0]);
        const b = levelOn(incomingEdges.find((e) => e.targetHandle === 'b') || incomingEdges[1]);
        Object.assign(node.data, { inputA: a, a, inputB: b, b });

        const inputs = Array.from(levelsByPin.values(), joinLevels);
        const value =
          node.type === 'output' || node.type === 'led'
            ? inputs[0] ?? 'Z'
            : evaluateGate(node.type, inputs, node.data.value as Level | undefined);
        if (value !== node.data.value) {
          node.data.value = value;
          changed = true;
        }
      }
    }
  };

  // Hand-wired transistors resolve to digital levels on their nets. Gates and elements may stand
  // before and after them, so both solvers take turns until neither changes anything.
  let nets: Nets = new Map();
  const hasTransistors = newNodes.some(({ type }) => ON_NETS.has(type ?? ''));
  if (hasTransistors) nets = solveSwitchNets(newNodes, wires, nodeMap);
  for (let round = 0; round < MAX_PASSES; round++) {
    relax(nets);
    if (!hasTransistors) break;
    const before = nets;
    nets = solveSwitchNets(newNodes, wires, nodeMap);
    if (Array.from(nets).every(([key, level]) => before.get(key) === level)) break;
  }

  for (const node of newNodes) {
    const level = node.type === 'output' ? nets.get(node.id) : undefined;
    if (level === undefined) continue;
    // Only a probe on a transistor floats; on a gate, the gate pass has the answer.
    const isOnTransistor = wires.some(({ source, target }) => {
      if (source !== node.id && target !== node.id) return false;
      return ON_NETS.has(nodeMap.get(source === node.id ? target : source)?.type ?? '');
    });
    if (level !== 'Z' || isOnTransistor) node.data.value = level;
  }

  // A junction shows the level of its wire.
  if (newNodes.some(isJunction)) {
    const isDriver = (pin: Pin): boolean => pinRole(nodeMap.get(pin.nodeId)!, pin) === 'out';
    for (const { pins, junctions } of findNets(currentNodes, currentEdges)) {
      const drivers = pins.filter(isDriver);
      const level =
        drivers.length > 0
          ? joinLevels(drivers.map((pin) => levelAt(nodeMap.get(pin.nodeId)!, pin.handle)))
          : pins.map((pin) => nets.get(`${pin.nodeId}/${normalizeTerminal(pin.handle)}`)).find((net) => net !== undefined);
      for (const id of junctions) nodeMap.get(id)!.data.value = level;
    }
  }

  return newNodes;
}
