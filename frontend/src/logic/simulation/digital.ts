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
import { findElement, getElementLookup, perLibrary } from '../library/personalLibrary';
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

/** Pre-indexed graph metadata for settling a digital circuit or island incrementally. */
export interface SettleOptions {
  /** Pre-computed electrical edges (with junctions resolved). */
  precomputedWires?: DigiEdge[];
  /** Node indices whose inputs or values changed since the last settled run. */
  seedIndices?: readonly number[];
  /** Optional output flag set to true when the final relaxation pass still had changes. */
  unsettledOut?: { value: boolean };
}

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
 * Run a digital circuit and report whether the top-level relaxation still changed on its final pass.
 * @param currentNodes - Array of circuit nodes to evaluate
 * @param currentEdges - Array of circuit edges defining connections
 * @param timeSeconds - Simulation elapsed time in seconds
 * @param unsettledOut - Output flag set to true if relaxation did not converge
 * @returns Array of evaluated nodes with updated states
 */
export function runSimulationWithStatus(
  currentNodes: DigiNode[],
  currentEdges: DigiEdge[],
  timeSeconds = 0,
  unsettledOut?: { value: boolean }
): DigiNode[] {
  return runCircuit(currentNodes, currentEdges, timeSeconds, [], unsettledOut);
}

/**
 * Run a circuit, with the elements that are not plain logic opened up into their parts.
 * @param nodes - Parts
 * @param edges - Wires
 * @param timeSeconds - Simulation time
 * @param inside - Ids of the elements around this circuit, against one that contains itself
 * @param unsettledOut - Optional flag set when relaxation remains unsettled
 * @returns The parts with their new levels, in the same order
 */
function runCircuit(
  nodes: DigiNode[],
  edges: DigiEdge[],
  timeSeconds: number,
  inside: string[],
  unsettledOut?: { value: boolean }
): DigiNode[] {
  const opened = openElements({ nodes, edges }, (element) => !isLogic(element), inside);
  const result = settle(opened.nodes, opened.edges, timeSeconds, inside, unsettledOut ? { unsettledOut } : undefined);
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
 * Min-heap of node indices so each relaxation pass visits only dirty nodes in ascending
 * node-array order, preserving exact evaluation order of the full-scan relaxation loop.
 */
class IndexMinHeap {
  private items: number[] = [];

  /** Number of queued indices. */
  get size(): number {
    return this.items.length;
  }

  /**
   * Insert a node index into the heap.
   * @param value - Node index
   */
  push(value: number): void {
    const arr = this.items;
    let i = arr.length;
    arr.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (arr[parent] <= value) break;
      arr[i] = arr[parent];
      i = parent;
    }
    arr[i] = value;
  }

  /**
   * Remove and return the smallest node index in the heap.
   * @returns Smallest queued node index
   */
  pop(): number {
    const arr = this.items;
    const min = arr[0];
    const last = arr.pop()!;
    if (arr.length > 0) {
      arr[0] = last;
      let i = 0;
      const len = arr.length;
      while (true) {
        const left = (i << 1) + 1;
        const right = left + 1;
        let smallest = i;
        if (left < len && arr[left] < arr[smallest]) smallest = left;
        if (right < len && arr[right] < arr[smallest]) smallest = right;
        if (smallest === i) break;
        const tmp = arr[i];
        arr[i] = arr[smallest];
        arr[smallest] = tmp;
        i = smallest;
      }
    }
    return min;
  }
}

/**
 * Pass levels from part to part until nothing changes any more. Preserves original node
 * object references for every part whose outputs did not change, and only evaluates nodes
 * whose inputs changed on each pass.
 *
 * @param currentNodes - Parts
 * @param currentEdges - Wires
 * @param timeSeconds - Simulation time
 * @param inside - Ids of the elements around this circuit
 * @param options - Optional precomputed electrical edges and incremental dirty seed indices
 * @returns Parts with their updated levels, sharing unchanged node references
 */
export function settle(
  currentNodes: DigiNode[],
  currentEdges: DigiEdge[],
  timeSeconds: number,
  inside: string[],
  options?: SettleOptions
): DigiNode[] {
  const n = currentNodes.length;
  if (n === 0) return currentNodes;

  // Copy-on-write node array: untouched nodes keep their original reference.
  const outNodes: DigiNode[] = currentNodes.slice();
  const cloned = new Uint8Array(n);
  const indexById = new Map<string, number>();
  const nodeMap = new Map<string, DigiNode>();
  for (let i = 0; i < n; i++) {
    const node = currentNodes[i];
    indexById.set(node.id, i);
    nodeMap.set(node.id, node);
  }

  /** Return a mutable copy of node i, cloning it at most once. */
  const mutableAt = (i: number): DigiNode => {
    if (!cloned[i]) {
      const orig = currentNodes[i];
      const copy: DigiNode = { ...orig, data: { ...orig.data } };
      outNodes[i] = copy;
      nodeMap.set(copy.id, copy);
      cloned[i] = 1;
    }
    return outNodes[i];
  };

  // Index incoming and outgoing electrical edges once per run (O(E)).
  const wires = options?.precomputedWires ?? electricalEdges(currentNodes, currentEdges);
  const incomingByTarget = new Map<string, DigiEdge[]>();
  const outgoingByIndex: number[][] = Array.from({ length: n }, () => []);
  for (const edge of wires) {
    const list = incomingByTarget.get(edge.target);
    if (list) list.push(edge);
    else incomingByTarget.set(edge.target, [edge]);
    const srcIdx = indexById.get(edge.source);
    const tgtIdx = indexById.get(edge.target);
    if (srcIdx !== undefined && tgtIdx !== undefined) {
      outgoingByIndex[srcIdx].push(tgtIdx);
    }
  }
  incomingByTarget.forEach((list) => {
    if (list.length > 1) {
      list.sort((e1, e2) => (e1.targetHandle || '').localeCompare(e2.targetHandle || ''));
    }
  });

  // Initialize clock nodes (legacy 'clock' and current 'clockSource').
  const clockChanged: number[] = [];
  for (let i = 0; i < n; i++) {
    const node = outNodes[i];
    if (node.type === 'clock' || node.type === 'clockSource') {
      const freq = Number(node.data.param) || 1;
      const period = 1 / freq;
      const nextVal = (timeSeconds % period) < (period / 2) ? 1 : 0;
      if (node.data.value !== nextVal) {
        mutableAt(i).data.value = nextVal;
        clockChanged.push(i);
      }
    }
  }

  /** Level on a part's terminal: what it drives, or for a transistor the level of the net. */
  const levelFrom = (nets: Nets, nodeId: string, handle: string | null | undefined): Level => {
    const node = nodeMap.get(nodeId);
    if (!node) return 'Z';
    return ON_NETS.has(node.type ?? '') ? nets.get(`${nodeId}/${normalizeTerminal(handle)}`) ?? 'Z' : levelAt(node, handle);
  };

  const inCurrent = new Uint8Array(n);
  const inNext = new Uint8Array(n);
  let curHeap = new IndexMinHeap();
  let nextHeap = new IndexMinHeap();
  let anyChanged = false;

  const enqueueCurrent = (idx: number): void => {
    if (!inCurrent[idx]) {
      inCurrent[idx] = 1;
      curHeap.push(idx);
    }
  };
  const enqueueNext = (idx: number): void => {
    if (!inNext[idx]) {
      inNext[idx] = 1;
      nextHeap.push(idx);
    }
  };

  /**
   * Compute gates, elements and outputs from their inputs, pass by pass in ascending
   * node index order, visiting only nodes whose inputs could have changed.
   */
  const relax = (nets: Nets, initialDirty: readonly number[] | null): boolean => {
    inCurrent.fill(0);
    inNext.fill(0);
    curHeap = new IndexMinHeap();
    nextHeap = new IndexMinHeap();

    if (initialDirty === null) {
      for (let i = 0; i < n; i++) {
        if (!NOT_COMPUTED.has(outNodes[i].type ?? '')) enqueueCurrent(i);
      }
    } else {
      for (const idx of initialDirty) {
        if (!NOT_COMPUTED.has(outNodes[idx].type ?? '')) enqueueCurrent(idx);
        for (const dep of outgoingByIndex[idx]) {
          if (!NOT_COMPUTED.has(outNodes[dep].type ?? '')) enqueueCurrent(dep);
        }
      }
    }

    let lastPassChanged = false;
    for (let pass = 0; curHeap.size > 0 && pass < MAX_PASSES; pass++) {
      let changed = false;
      while (curHeap.size > 0) {
        const idx = curHeap.pop();
        inCurrent[idx] = 0;
        const node = outNodes[idx];
        if (NOT_COMPUTED.has(node.type ?? '')) continue;
        const incomingEdges = incomingByTarget.get(node.id) ?? NO_EDGES;

        // One level per input pin. Wires without a pin name each count as their own input.
        const levelsByPin = new Map<string | DigiEdge, Level[]>();
        for (const edge of incomingEdges) {
          const pin = node.type === 'output' ? '' : edge.targetHandle ?? edge;
          const prev = levelsByPin.get(pin);
          const lvl = levelFrom(nets, edge.source, edge.sourceHandle);
          if (prev) prev.push(lvl);
          else levelsByPin.set(pin, [lvl]);
        }

        if (node.type === ELEMENT) {
          const levels = new Map<string, Level>();
          levelsByPin.forEach((all, pin) => {
            if (typeof pin === 'string') levels.set(terminalOf(pin), joinLevels(all));
          });
          const { outputs, memory } = runElement(node, levels, timeSeconds, inside);
          const outputsChanged = !isSame(outputs, node.data.value);
          const memoryChanged = !isSame(memory, node.data.memory);
          if (!outputsChanged && !memoryChanged) continue;
          const target = mutableAt(idx);
          target.data.value = outputs;
          if (memory) target.data.memory = memory;
          changed = true;
          anyChanged = true;
          // Re-run stateful elements on the next pass whenever internal memory changed
          // so deep internal chains finish propagating on the first solve.
          if (memoryChanged) enqueueNext(idx);
          for (const dep of outgoingByIndex[idx]) {
            if (NOT_COMPUTED.has(outNodes[dep].type ?? '')) continue;
            if (dep > idx) enqueueCurrent(dep);
            else enqueueNext(dep);
          }
          continue;
        }

        // Input port indicators for the gate symbols
        const levelOn = (edge: DigiEdge | undefined): 0 | 1 =>
          edge && levelFrom(nets, edge.source, edge.sourceHandle) === 1 ? 1 : 0;
        const a = levelOn(incomingEdges.find((e) => e.targetHandle === 'a') || incomingEdges[0]);
        const b = levelOn(incomingEdges.find((e) => e.targetHandle === 'b') || incomingEdges[1]);
        if (
          node.data.inputA !== a ||
          node.data.a !== a ||
          node.data.inputB !== b ||
          node.data.b !== b
        ) {
          Object.assign(mutableAt(idx).data, { inputA: a, a, inputB: b, b });
          anyChanged = true;
        }

        const inputs = Array.from(levelsByPin.values(), joinLevels);
        const value =
          node.type === 'output' || node.type === 'led'
            ? inputs[0] ?? 'Z'
            : evaluateGate(node.type, inputs, node.data.value as Level | undefined);
        if (value !== node.data.value) {
          mutableAt(idx).data.value = value;
          changed = true;
          anyChanged = true;
          for (const dep of outgoingByIndex[idx]) {
            if (NOT_COMPUTED.has(outNodes[dep].type ?? '')) continue;
            if (dep > idx) enqueueCurrent(dep);
            else enqueueNext(dep);
          }
        }
      }
      lastPassChanged = changed;
      if (!changed) break;
      // Swap next pass heap into current pass heap.
      const tmpHeap = curHeap;
      curHeap = nextHeap;
      nextHeap = tmpHeap;
      inCurrent.set(inNext);
      inNext.fill(0);
    }
    return lastPassChanged;
  };

  // Hand-wired transistors resolve to digital levels on their nets. Gates and elements may stand
  // before and after them, so both solvers take turns until neither changes anything.
  let nets: Nets = new Map();
  const hasTransistors = outNodes.some(({ type }) => ON_NETS.has(type ?? ''));
  if (hasTransistors) nets = solveSwitchNets(outNodes, wires, nodeMap);

  const initialSeed: readonly number[] | null =
    !hasTransistors && options?.seedIndices !== undefined
      ? clockChanged.length > 0
        ? [...options.seedIndices, ...clockChanged]
        : options.seedIndices
      : null;

  let unsettled = false;
  for (let round = 0; round < MAX_PASSES; round++) {
    let seed: readonly number[] | null;
    if (round === 0) {
      seed = initialSeed;
    } else {
      // Subsequent rounds only happen when transistors exist and switch nets changed.
      seed = null;
    }
    const stillChanging = relax(nets, seed);
    if (!hasTransistors) {
      unsettled = stillChanging;
      break;
    }
    const before = nets;
    nets = solveSwitchNets(outNodes, wires, nodeMap);
    let netsChanged = false;
    nets.forEach((level, key) => {
      if (before.get(key) !== level) netsChanged = true;
    });
    if (!netsChanged) {
      unsettled = stillChanging;
      break;
    }
    if (round === MAX_PASSES - 1) unsettled = true;
  }
  if (options?.unsettledOut) options.unsettledOut.value = unsettled;

  if (hasTransistors) {
    for (let i = 0; i < n; i++) {
      const node = outNodes[i];
      const level = node.type === 'output' ? nets.get(node.id) : undefined;
      if (level === undefined) continue;
      // Only a probe on a transistor floats; on a gate, the gate pass has the answer.
      const isOnTransistor = wires.some(({ source, target }) => {
        if (source !== node.id && target !== node.id) return false;
        return ON_NETS.has(nodeMap.get(source === node.id ? target : source)?.type ?? '');
      });
      if ((level !== 'Z' || isOnTransistor) && node.data.value !== level) {
        mutableAt(i).data.value = level;
        anyChanged = true;
      }
    }
  }

  // A junction shows the level of its wire.
  if (outNodes.some(isJunction)) {
    const lookup = getElementLookup();
    const isDriver = (pin: Pin): boolean => pinRole(nodeMap.get(pin.nodeId)!, pin, lookup) === 'out';
    for (const { pins, junctions } of findNets(outNodes, currentEdges, lookup)) {
      if (junctions.length === 0) continue;
      const drivers = pins.filter(isDriver);
      const level =
        drivers.length > 0
          ? joinLevels(drivers.map((pin) => levelAt(nodeMap.get(pin.nodeId)!, pin.handle)))
          : pins.map((pin) => nets.get(`${pin.nodeId}/${normalizeTerminal(pin.handle)}`)).find((net) => net !== undefined);
      for (const id of junctions) {
        const jIdx = indexById.get(id);
        if (jIdx !== undefined && outNodes[jIdx].data.value !== level) {
          mutableAt(jIdx).data.value = level;
          anyChanged = true;
        }
      }
    }
  }

  return anyChanged ? outNodes : currentNodes;
}
