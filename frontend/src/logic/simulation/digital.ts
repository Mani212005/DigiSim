/**
 * @file digital.ts
 * @description Digital circuit evaluation - Relaxation algorithm propagates 0/1/Z/X
 * logic values gate-by-gate until stable, resolving feedback loops and latches.
 * Runs the user's own elements as units that keep their state, and
 * switch-level CMOS transistor networks (NMOS/PMOS + supplies) so hand-wired
 * transistor gates simulate to the correct truth table.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode, ElementMemory, NodeData } from '../../types';
import { ELEMENT, innerId, isLogic, openElements, pinNode, pinNodes } from '../library/elements';
import type { OpenedCircuit } from '../library/elements';
import { findElement, getElementLookup, perLibrary } from '../library/personalLibrary';
import { clockLevel, isClock, isOnAt, START, timersOf } from './clocks';
import type { SimulationTime } from './clocks';
import { evaluateGate } from './evaluateGate';
import { sourceLevels } from './islands';
import { electricalEdges, findNets } from '../wiring/nets';
import { isJunction, pinRole, terminalOf } from '../wiring/pins';
import type { Pin } from '../wiring/pins';
import { normalizeTerminal, solveSwitchNets } from './switchLevel';
import type { SwitchValue } from './switchLevel';

export type SimulateCircuit = (
  currentNodes: DigiNode[],
  currentEdges: DigiEdge[],
  time?: SimulationTime
) => DigiNode[];

export type Level = number | string;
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

/**
 * Level a part puts on one of its outputs.
 * @param node - A part
 * @param handle - Handle id of the output
 * @param sources - Levels from sourceLevels(). Without them, a source counts as the only supply
 * @returns The level
 */
export const levelAt = (node: DigiNode, handle: string | null | undefined, sources = sourceLevels([node], [])): Level => {
  if (node.type === 'vsource' && terminalOf(handle) === 'neg') return 0;
  if (node.type === 'vdd' || node.type === 'vsource') return sources.get(node.id) ?? 'X';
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
 * @param time - How long the simulation has run
 * @returns Array of evaluated nodes with updated states
 */
export const runSimulation: SimulateCircuit = (currentNodes, currentEdges, time = START) =>
  runCircuit(currentNodes, currentEdges, time, []).nodes;

/** A circuit with its levels. */
export interface SolvedLevels {
  nodes: DigiNode[];
  /** The same with the elements that are not plain logic opened up, so also with what is inside those. */
  opened: OpenedCircuit;
  /** The level that arrives at an input of a part in the opened circuit. */
  levelInto: (pin: Pick<Pin, 'nodeId' | 'handle'>) => Level;
}

/**
 * Run a circuit, with the elements that are not plain logic opened up into their parts.
 * @param nodes - Parts
 * @param edges - Wires
 * @param time - How long the simulation has run
 * @param inside - Ids of the elements around this circuit, against one that contains itself
 * @returns The parts with their new levels, in the same order
 */
export function runCircuit(nodes: DigiNode[], edges: DigiEdge[], time = START, inside: string[] = []): SolvedLevels {
  const opened = openElements({ nodes, edges }, (element) => !isLogic(element), inside);
  const { nodes: result, levelInto } = settle(opened.nodes, wiringOf(opened.nodes, opened.edges), time, inside);
  const solved = { opened: { ...opened, nodes: result }, levelInto };
  if (opened.ownerOf.size === 0) return { ...solved, nodes: result };
  const byId = new Map(result.map((node) => [node.id, node]));
  const canvas = nodes.map((node) => {
    const same = byId.get(node.id);
    if (same) return same;
    const pins = findElement(node.data.subcircuitRef)?.pins ?? [];
    const value = Object.fromEntries(pins.map(({ id }) => [id, (byId.get(innerId(node.id, id))?.data.value as Level) ?? 'Z']));
    return isSame(value, node.data.value) ? node : { ...node, data: { ...node.data, value } };
  });
  return { ...solved, nodes: canvas };
}

/**
 * Run one element for the levels on its pins.
 * @param node - Placed element
 * @param levels - Level per wired pin
 * @param time - How long the simulation has run
 * @param inside - Ids of the elements around it
 * @returns Its outputs and new state; nothing when this browser does not have the element
 */
function runElement(node: DigiNode, levels: Map<string, Level>, time: SimulationTime, inside: string[]): ElementResult {
  const element = findElement(node.data.subcircuitRef);
  if (!element) return { outputs: {} };
  if (inside.includes(element.id)) return { outputs: (node.data.value as Record<string, Level>) || {} };

  const memory = hasMemory(element) ? node.data.memory ?? {} : undefined;
  const key = JSON.stringify([inside, timersOf(element).clocks.map((rate) => isOnAt(time.micros, rate)), Array.from(levels), memory]);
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
    runCircuit(contents, element.subcircuit.edges, time, [...inside, element.id]).nodes.map((part) => [part.id, part])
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

/** What the simulation writes on a part of a digital circuit. */
type Written = Pick<NodeData, 'value' | 'memory' | 'a' | 'b' | 'inputA' | 'inputB'>;
const WRITTEN = ['value', 'memory', 'a', 'b', 'inputA', 'inputB'] as const;

/** Who listens to whom. It stays true until a part or a wire is added, removed or replaced. */
export interface Wiring {
  /** Wires between parts only. */
  wires: DigiEdge[];
  indexOf: Map<string, number>;
  /** Wires into each part, sorted by pin name ('a', 'b', 'c', ...). */
  incoming: Map<string, DigiEdge[]>;
  /** Indices of the parts whose level is computed from their inputs. */
  computed: number[];
  /** Per part, the computed parts that listen to it. */
  listeners: Map<string, number[]>;
  clocks: number[];
  /** Wires with junctions on them, and what drives them. */
  joined: { junctions: string[]; pins: Pin[]; drivers: Pin[] }[];
}

/**
 * Find out who listens to whom.
 * @param nodes - Parts
 * @param edges - Wires
 * @returns The wiring, for settle()
 */
export function wiringOf(nodes: DigiNode[], edges: DigiEdge[]): Wiring {
  const wires = electricalEdges(nodes, edges);
  const indexOf = new Map(nodes.map(({ id }, index) => [id, index]));
  const incoming = new Map<string, DigiEdge[]>();
  for (const edge of wires) {
    const list = incoming.get(edge.target);
    if (list) list.push(edge);
    else incoming.set(edge.target, [edge]);
  }
  incoming.forEach((list) => list.sort((e1, e2) => (e1.targetHandle || '').localeCompare(e2.targetHandle || '')));

  const indices = nodes.map((_, index) => index);
  const computed = indices.filter((index) => !NOT_COMPUTED.has(nodes[index].type ?? ''));
  const listeners = new Map<string, number[]>();
  for (const index of computed) {
    for (const { source } of incoming.get(nodes[index].id) ?? NO_EDGES) {
      const list = listeners.get(source);
      if (list) list.push(index);
      else listeners.set(source, [index]);
    }
  }

  const lookup = getElementLookup();
  const isDriver = (pin: Pin): boolean => pinRole(nodes[indexOf.get(pin.nodeId)!], pin, lookup) === 'out';
  const joined = nodes.some(isJunction)
    ? findNets(nodes, edges, lookup)
        .filter(({ junctions }) => junctions.length > 0)
        .map(({ junctions, pins }) => ({ junctions, pins, drivers: pins.filter(isDriver) }))
    : [];
  return { wires, indexOf, incoming, computed, listeners, joined, clocks: indices.filter((index) => isClock(nodes[index])) };
}

/**
 * Pass levels from part to part until nothing changes any more.
 * @param nodes - Parts
 * @param wiring - Who listens to whom
 * @param time - How long the simulation has run
 * @param inside - Ids of the elements around this circuit
 * @param due - Indices of the parts that were changed since they were last computed, or did not
 *   settle then. All others agree with their inputs already. Without it, every part is computed.
 * @returns The parts with their levels: one that stays the same is the same object, and so is the
 *   list. The indices of those that never settle, such as a ring of inverters. And the level that
 *   arrives at an input
 */
export function settle(
  nodes: DigiNode[],
  { wires, indexOf, incoming, computed, listeners, clocks, joined }: Wiring,
  time: SimulationTime,
  inside: string[],
  due?: readonly number[]
): { nodes: DigiNode[]; restless: number[]; levelInto: SolvedLevels['levelInto'] } {
  const newNodes = nodes.slice();
  const sources = sourceLevels(nodes, wires);
  const nodeOf = (id: string): DigiNode | undefined => newNodes[indexOf.get(id) ?? -1];
  /** Write on a copy of the part, made the first time. */
  const write = (index: number, change: Partial<Written>): void => {
    if (newNodes[index] === nodes[index]) newNodes[index] = { ...nodes[index], data: { ...nodes[index].data } };
    Object.assign(newNodes[index].data, change);
  };

  const begin = new Set(due);
  for (const index of clocks) {
    const value = clockLevel(nodes[index], time);
    if (value === nodes[index].data.value) continue;
    write(index, { value });
    begin.add(index);
  }

  /** Level on a part's terminal: what it drives, or for a transistor the level of the net. */
  const levelFrom = (nets: Nets, nodeId: string, handle: string | null | undefined): Level => {
    const node = nodeOf(nodeId);
    if (!node) return 'Z';
    return ON_NETS.has(node.type ?? '') ? nets.get(`${nodeId}/${normalizeTerminal(handle)}`) ?? 'Z' : levelAt(node, handle, sources);
  };

  /** Levels on the inputs of a part. Wires without a pin name each count as their own input. */
  const inputsOf = (node: DigiNode, nets: Nets): Map<string | DigiEdge, Level> => {
    const levels = new Map<string | DigiEdge, Level[]>();
    for (const edge of incoming.get(node.id) ?? NO_EDGES) {
      const pin = node.type === 'output' ? '' : edge.targetHandle ?? edge;
      const level = levelFrom(nets, edge.source, edge.sourceHandle);
      const others = levels.get(pin);
      if (others) others.push(level);
      else levels.set(pin, [level]);
    }
    return new Map(Array.from(levels, ([pin, all]) => [pin, joinLevels(all)]));
  };

  /** Compute a gate, element or output from its inputs. Gives nothing when it stays as it is. */
  const compute = (node: DigiNode, nets: Nets): Partial<Written> | undefined => {
    const inputs = inputsOf(node, nets);
    if (node.type === ELEMENT) {
      const levels = new Map<string, Level>();
      inputs.forEach((level, pin) => {
        if (typeof pin === 'string') levels.set(terminalOf(pin), level);
      });
      const { outputs, memory } = runElement(node, levels, time, inside);
      if (isSame(outputs, node.data.value) && isSame(memory, node.data.memory)) return undefined;
      return { value: outputs, ...(memory && { memory }) };
    }
    const all = Array.from(inputs.values());
    const value =
      node.type === 'output' || node.type === 'led'
        ? all[0] ?? 'Z'
        : evaluateGate(node.type, all, node.data.value as Level | undefined);
    return value === node.data.value ? undefined : { value };
  };

  const listenersTo = (indices: Iterable<number>): number[] =>
    Array.from(new Set(Array.from(indices).flatMap((index) => listeners.get(nodes[index].id) ?? [])));
  /** Every part that was computed. Only those can have new levels on their inputs. */
  const visited = new Set<number>();
  let restless: number[] = [];

  /**
   * Let levels travel until all parts agree. Every part takes the same time: all of them look at
   * their inputs first, and then change together. So a clock edge reaches every flip-flop before any
   * of them has changed, in whatever order the parts were placed.
   */
  const relax = (nets: Nets, first: number[]): void => {
    const before = new Map<number, Pick<NodeData, 'value' | 'memory'>>();
    const change = (index: number, to: Partial<Written>): void => {
      const { value, memory } = newNodes[index].data;
      if (!before.has(index)) before.set(index, { value, memory });
      write(index, to);
    };
    const longest = computed.length + MAX_PASSES;
    const late = new Set<number>();
    restless = [];
    let next = first;
    for (let moment = 0; next.length > 0 && moment < 2 * longest; moment++) {
      const changes = next.flatMap((index) => {
        visited.add(index);
        const to = compute(newNodes[index], nets);
        return to ? [{ index, to }] : [];
      });
      for (const { index, to } of changes) change(index, to);
      if (moment >= longest) for (const { index } of changes) late.add(index);
      next = listenersTo(changes.map(({ index }) => index));
    }
    if (next.length === 0) return;

    // What still changes goes round in circles: the two gates of a latch that was just placed, which
    // flip together, or a ring of inverters. Now one goes first. That settles a latch. A ring never
    // settles, so it stops where it began: otherwise the canvas would be solved again without end.
    const turning = Array.from(late).sort((a, b) => a - b);
    for (const index of turning) write(index, before.get(index)!);
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let isSettled = true;
      for (const index of turning) {
        const to = compute(newNodes[index], nets);
        if (!to) continue;
        write(index, to);
        isSettled = false;
      }
      const isWhereItBegan = turning.every((index) => {
        const { value, memory } = before.get(index)!;
        return isSame(newNodes[index].data.value, value) && isSame(newNodes[index].data.memory, memory);
      });
      if (isSettled) return;
      if (isWhereItBegan) break;
    }
    restless = turning;
  };

  // Hand-wired transistors resolve to digital levels on their nets. Gates and elements may stand
  // before and after them, so both solvers take turns until neither changes anything.
  const hasTransistors = nodes.some(({ type }) => ON_NETS.has(type ?? ''));
  const solveNets = (): Nets => solveSwitchNets(newNodes, wires, new Map(newNodes.map((node) => [node.id, node])));
  let nets: Nets = hasTransistors ? solveNets() : new Map();
  if (due && !hasTransistors) {
    const touched = new Set([...listenersTo(begin), ...Array.from(begin)]);
    relax(nets, computed.filter((index) => touched.has(index)));
  } else {
    for (let round = 0; round < MAX_PASSES; round++) {
      relax(nets, computed);
      if (!hasTransistors) break;
      const before = nets;
      nets = solveNets();
      if (Array.from(nets).every(([key, level]) => before.get(key) === level)) break;
    }
  }

  // Input port indicators for the gate symbols
  visited.forEach((index) => {
    const { id, type, data } = newNodes[index];
    if (type === ELEMENT) return;
    const edges = incoming.get(id) ?? NO_EDGES;
    const levelOn = (edge: DigiEdge | undefined): 0 | 1 =>
      edge && levelFrom(nets, edge.source, edge.sourceHandle) === 1 ? 1 : 0;
    const a = levelOn(edges.find((e) => e.targetHandle === 'a') || edges[0]);
    const b = levelOn(edges.find((e) => e.targetHandle === 'b') || edges[1]);
    if (data.a !== a || data.b !== b || data.inputA !== a || data.inputB !== b) write(index, { inputA: a, a, inputB: b, b });
  });

  if (hasTransistors) {
    newNodes.forEach(({ id, type }, index) => {
      const level = type === 'output' ? nets.get(id) : undefined;
      if (level === undefined) return;
      // Only a probe on a transistor floats; on a gate, the gate pass has the answer.
      const isOnTransistor = wires.some(({ source, target }) => {
        if (source !== id && target !== id) return false;
        return ON_NETS.has(nodeOf(source === id ? target : source)?.type ?? '');
      });
      if (level !== 'Z' || isOnTransistor) write(index, { value: level });
    });
  }

  // A junction shows the level of its wire.
  for (const { junctions, pins, drivers } of joined) {
    const level =
      drivers.length > 0
        ? joinLevels(drivers.map((pin) => levelAt(nodeOf(pin.nodeId)!, pin.handle, sources)))
        : pins.map((pin) => nets.get(`${pin.nodeId}/${normalizeTerminal(pin.handle)}`)).find((net) => net !== undefined);
    for (const id of junctions) if (nodeOf(id)!.data.value !== level) write(indexOf.get(id)!, { value: level });
  }

  let isChanged = false;
  newNodes.forEach(({ data }, index) => {
    if (newNodes[index] === nodes[index]) return;
    if (WRITTEN.every((key) => isSame(data[key], nodes[index].data[key]))) newNodes[index] = nodes[index];
    else isChanged = true;
  });
  const levelInto: SolvedLevels['levelInto'] = ({ nodeId, handle }) =>
    joinLevels(
      (incoming.get(nodeId) ?? NO_EDGES)
        .filter(({ targetHandle }) => (targetHandle ?? null) === handle)
        .map(({ source, sourceHandle }) => levelFrom(nets, source, sourceHandle))
    );
  return { nodes: isChanged ? newNodes : nodes, restless, levelInto };
}
