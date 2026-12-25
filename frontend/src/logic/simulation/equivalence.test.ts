/**
 * @file equivalence.test.ts
 * @description Permanent equivalence test suite comparing the optimized simulation
 * engine against a faithful copy of PR 56's unoptimized reference solver across:
 * 1. Targeted regression tests (clocks, conflicting supplies, deep chains inside
 *    stateful elements, wires to missing parts, hand-edited levels, latches, rings).
 * 2. Randomized fuzzing across logic, transistor, element, analog, mixed-all, and
 *    blinking-board circuits with time advancing and multi-step edits.
 * 3. Performance invariants (structural sharing, reachable-cone updates, wire cache,
 *    and single-pass netlist generation).
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode, ElementMemory, NodeData } from '../../types';
import { buildAllNetlists, buildNetlist, findCircuits } from '../circuitAnalysis';
import { ELEMENT, innerId, isLogic, openAll, openElements, pinNode, pinNodes } from '../library/elements';
import { findElement, saveElements } from '../library/personalLibrary';
import { drawnWires } from '../../components/canvas/drawnWires';
import type { DrawnWiresCache } from '../../components/canvas/drawnWires';
import { electricalCircuit, electricalEdges, findNets } from '../wiring/nets';
import { isJunction, pinRole, terminalOf } from '../wiring/pins';
import type { Pin } from '../wiring/pins';
import { supplyVolts } from '../wiring/supplies';
import { evaluateGate } from './evaluateGate';
import { ANALOG_TYPES, partitionIslands } from './islands';
import { solveAnalogIsland } from './mna';
import { normalizeTerminal, solveSwitchNets } from './switchLevel';
import type { SwitchValue } from './switchLevel';
import { createSimulationSession, simulate } from './index';
import { solveFor } from './readings';

type Level = number | string;
type Nets = Map<string, SwitchValue>;

/** Deterministic PRNG (Mulberry32) so randomized equivalence runs are reproducible. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Reference (unoptimized PR 56) simulation engine for exact comparison
// ---------------------------------------------------------------------------

const REF_MAX_PASSES = 50;
const REF_NOT_COMPUTED: ReadonlySet<string> = new Set([
  'input', 'clock', 'clockSource', 'vsource', 'vdd', 'ground', 'nmos', 'pmos', 'port', 'junction',
  'resistor', 'potentiometer', 'analogSwitch',
]);
const REF_NO_LEVEL: ReadonlySet<string> = new Set([
  'resistor', 'potentiometer', 'analogSwitch', 'led', 'hardware',
]);
const REF_ON_NETS: ReadonlySet<string> = new Set(['nmos', 'pmos', 'port']);
const REF_SWITCH_DIGITAL: ReadonlySet<string> = new Set([
  'nmos', 'pmos', 'subckt', 'vsource', 'vdd', 'ground', 'clockSource', 'port',
]);
const REF_PARTS_WITHOUT_MODEL: ReadonlyMap<string, string> = new Map([
  ['capacitor', 'a capacitor'],
  ['inductor', 'an inductor'],
  ['bjtNpn', 'an NPN transistor'],
  ['bjtPnp', 'a PNP transistor'],
]);
const REF_MIXED_WARNING =
  'Analog parts can’t drive gates yet — connect them via board pins (coming in S3)';
const REF_READINGS = [
  'current', 'voltageDrop', 'voltages', 'brightness', 'region', 'vth', 'simWarning', 'notSimulated',
] as const;

/** Reference joinLevels from PR 56. */
const refJoinLevels = (levels: Level[]): Level => {
  const driven = Array.from(new Set(levels.filter((level) => level !== 'Z')));
  return driven.length === 0 ? 'Z' : driven.length === 1 ? driven[0] : 'X';
};

/** Reference levelAt from PR 56 (includes NO_LEVEL). */
const refLevelAt = (node: DigiNode, handle: string | null | undefined): Level => {
  if (node.type === 'vdd') return supplyVolts(node) > 0 ? 1 : 0;
  if (node.type === 'vsource') return terminalOf(handle) === 'neg' ? 0 : 1;
  if (node.type === 'ground') return 0;
  if (REF_NO_LEVEL.has(node.type ?? '')) return 'X';
  const { value } = node.data;
  if (typeof value === 'object' && value !== null) return value[terminalOf(handle)] ?? 'Z';
  return value ?? 'Z';
};

/** Reference hasMemory check from PR 56. */
function refHasMemory(element: CustomComponentDefinition, visited: Set<string> = new Set()): boolean {
  if (visited.has(element.id)) return false;
  visited.add(element.id);
  const { nodes, edges } = element.subcircuit;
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
    if (inner && refHasMemory(inner, new Set(visited))) return true;
    if (!inner && !(node.type?.endsWith('Gate') ?? false)) return false;
    const reached = new Set<string>();
    const pending = [...(listeners.get(node.id) ?? [])];
    while (pending.length > 0) {
      const id = pending.pop()!;
      if (id === node.id) return true;
      if (reached.has(id)) continue;
      reached.add(id);
      pending.push(...(listeners.get(id) ?? []));
    }
    return false;
  });
}

const refIsSame = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Reference full-scan settle() from PR 56. */
function refSettle(currentNodes: DigiNode[], currentEdges: DigiEdge[], timeSeconds: number, inside: string[]): DigiNode[] {
  const newNodes: DigiNode[] = currentNodes.map((node) => ({ ...node, data: { ...node.data } }));
  const nodeMap = new Map<string, DigiNode>(newNodes.map((node) => [node.id, node]));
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
  for (const node of newNodes) {
    if (node.type === 'clock' || node.type === 'clockSource') {
      const freq = Number(node.data.param) || 1;
      const period = 1 / freq;
      node.data.value = (timeSeconds % period) < (period / 2) ? 1 : 0;
    }
  }
  const levelFrom = (nets: Nets, nodeId: string, handle: string | null | undefined): Level => {
    const node = nodeMap.get(nodeId);
    if (!node) return 'Z';
    return REF_ON_NETS.has(node.type ?? '') ? nets.get(`${nodeId}/${normalizeTerminal(handle)}`) ?? 'Z' : refLevelAt(node, handle);
  };
  const relax = (nets: Nets): void => {
    let changed = true;
    for (let pass = 0; changed && pass < REF_MAX_PASSES; pass++) {
      changed = false;
      for (const node of newNodes) {
        if (REF_NOT_COMPUTED.has(node.type ?? '')) continue;
        const incomingEdges = incomingByTarget.get(node.id) ?? [];
        const levelsByPin = new Map<string | DigiEdge, Level[]>();
        for (const edge of incomingEdges) {
          const pin = node.type === 'output' ? '' : edge.targetHandle ?? edge;
          levelsByPin.set(pin, [...(levelsByPin.get(pin) ?? []), levelFrom(nets, edge.source, edge.sourceHandle)]);
        }
        if (node.type === ELEMENT) {
          const levels = new Map<string, Level>();
          levelsByPin.forEach((all, pin) => {
            if (typeof pin === 'string') levels.set(terminalOf(pin), refJoinLevels(all));
          });
          const element = findElement(node.data.subcircuitRef);
          let outputs: Record<string, Level> = {};
          let memory: ElementMemory | undefined;
          if (element) {
            if (inside.includes(element.id)) {
              outputs = (node.data.value as Record<string, Level>) || {};
            } else {
              const prevMem = refHasMemory(element) ? node.data.memory ?? {} : undefined;
              const driven = new Map<string, DigiNode>();
              for (const { id, type } of element.pins) {
                if (type === 'OUTPUT') continue;
                for (const symbol of pinNodes(element, id)) {
                  const level = levels.get(id) ?? (symbol.type === 'input' ? 'Z' : undefined);
                  if (level !== undefined) driven.set(symbol.id, { ...symbol, type: 'input', data: { ...symbol.data, value: level } });
                }
              }
              const contents = element.subcircuit.nodes.map((part) => {
                const kept = prevMem?.[part.id];
                return driven.get(part.id) ?? (kept ? { ...part, data: { ...part.data, ...kept } } : part);
              });
              const after = new Map(
                refRunCircuit(contents, element.subcircuit.edges, timeSeconds, [...inside, element.id]).map((part) => [part.id, part])
              );
              for (const { id, type } of element.pins) {
                const symbol = type === 'OUTPUT' ? pinNode(element, id) : undefined;
                if (type === 'OUTPUT') outputs[id] = (symbol && (after.get(symbol.id)?.data.value as Level)) ?? 'Z';
              }
              if (prevMem) {
                memory = {};
                after.forEach((part, id) => {
                  if (!(part.type?.endsWith('Gate') ?? false) && part.type !== ELEMENT) return;
                  memory![id] = { value: part.data.value, ...(part.data.memory && { memory: part.data.memory }) };
                });
              }
            }
          }
          if (refIsSame(outputs, node.data.value) && refIsSame(memory, node.data.memory)) continue;
          node.data.value = outputs;
          if (memory) node.data.memory = memory;
          changed = true;
          continue;
        }
        const levelOn = (edge: DigiEdge | undefined): 0 | 1 =>
          edge && levelFrom(nets, edge.source, edge.sourceHandle) === 1 ? 1 : 0;
        const a = levelOn(incomingEdges.find((e) => e.targetHandle === 'a') || incomingEdges[0]);
        const b = levelOn(incomingEdges.find((e) => e.targetHandle === 'b') || incomingEdges[1]);
        Object.assign(node.data, { inputA: a, a, inputB: b, b });
        const inputs = Array.from(levelsByPin.values(), refJoinLevels);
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
  let nets: Nets = new Map();
  const hasTransistors = newNodes.some(({ type }) => REF_ON_NETS.has(type ?? ''));
  if (hasTransistors) nets = solveSwitchNets(newNodes, wires, nodeMap);
  for (let round = 0; round < REF_MAX_PASSES; round++) {
    relax(nets);
    if (!hasTransistors) break;
    const before = nets;
    nets = solveSwitchNets(newNodes, wires, nodeMap);
    if (Array.from(nets).every(([key, level]) => before.get(key) === level)) break;
  }
  for (const node of newNodes) {
    const level = node.type === 'output' ? nets.get(node.id) : undefined;
    if (level === undefined) continue;
    const isOnTransistor = wires.some(({ source, target }) => {
      if (source !== node.id && target !== node.id) return false;
      return REF_ON_NETS.has(nodeMap.get(source === node.id ? target : source)?.type ?? '');
    });
    if (level !== 'Z' || isOnTransistor) node.data.value = level;
  }
  if (newNodes.some(isJunction)) {
    const isDriver = (pin: Pin): boolean => pinRole(nodeMap.get(pin.nodeId)!, pin) === 'out';
    for (const { pins, junctions } of findNets(currentNodes, currentEdges)) {
      const drivers = pins.filter(isDriver);
      const level =
        drivers.length > 0
          ? refJoinLevels(drivers.map((pin) => refLevelAt(nodeMap.get(pin.nodeId)!, pin.handle)))
          : pins.map((pin) => nets.get(`${pin.nodeId}/${normalizeTerminal(pin.handle)}`)).find((net) => net !== undefined);
      for (const id of junctions) nodeMap.get(id)!.data.value = level;
    }
  }
  return newNodes;
}

/** Reference runCircuit() from PR 56. */
function refRunCircuit(nodes: DigiNode[], edges: DigiEdge[], timeSeconds: number, inside: string[]): DigiNode[] {
  const opened = openElements({ nodes, edges }, (element) => !isLogic(element), inside);
  const result = refSettle(opened.nodes, opened.edges, timeSeconds, inside);
  if (opened.ownerOf.size === 0) return result;
  const byId = new Map(result.map((node) => [node.id, node]));
  return nodes.map((node) => {
    const same = byId.get(node.id);
    if (same) return same;
    const pins = findElement(node.data.subcircuitRef)?.pins ?? [];
    const value = Object.fromEntries(pins.map(({ id }) => [id, (byId.get(innerId(node.id, id))?.data.value as Level) ?? 'Z']));
    return refIsSame(value, node.data.value) ? node : { ...node, data: { ...node.data, value } };
  });
}

/** Reference whole-canvas simulate() from PR 56 verbatim. */
function refSimulate(nodes: DigiNode[], edges: DigiEdge[], timeSeconds = 0): DigiNode[] {
  // Digital pass always runs at timeSeconds = 0 in PR 54 / PR 56.
  const result = refRunCircuit(nodes, edges, 0, []);
  const opened = openAll({ nodes, edges });
  const circuit = electricalCircuit(opened.nodes, opened.edges);
  for (const node of result) {
    if (ANALOG_TYPES.has(node.type ?? '') || ['hardware', 'customComponent', 'output'].includes(node.type ?? '')) {
      for (const key of REF_READINGS) delete node.data[key];
    }
  }
  const byId = new Map(result.map((node) => [node.id, node]));
  const flag = (id: string, warning: string): void => {
    const node = byId.get(opened.ownerOf.get(id) ?? id);
    if (node) Object.assign(node.data, { simWarning: warning, notSimulated: true });
  };
  const flagOutputs = (parts: DigiNode[]): void => {
    for (const { id, type } of parts) {
      const output = type === 'output' ? byId.get(id) : undefined;
      if (output?.data.value === 'X') output.data.notSimulated = true;
    }
  };
  const isAnalog = ({ type }: DigiNode): boolean => ANALOG_TYPES.has(type ?? '');
  const isUnmodelled = ({ type }: DigiNode): boolean => REF_PARTS_WITHOUT_MODEL.has(type ?? '');
  const isBoard = ({ type }: DigiNode): boolean => type === 'hardware';
  if (!circuit.nodes.some((node) => isAnalog(node) || isUnmodelled(node) || isBoard(node))) return result;

  const voltages = new Map<string, Record<string, number>>();
  for (const island of partitionIslands(circuit.nodes, circuit.edges)) {
    const unmodelled = island.nodes.find(isUnmodelled);
    if (unmodelled) {
      const reason = `Not simulated: this circuit has ${REF_PARTS_WITHOUT_MODEL.get(unmodelled.type ?? '')}, which DigiSim cannot simulate yet`;
      for (const node of island.nodes) if (isAnalog(node) || isUnmodelled(node)) flag(node.id, reason);
      flagOutputs(island.nodes);
    } else if (island.kind === 'analog') {
      solveAnalogIsland(island.nodes, island.edges, timeSeconds).forEach((outputs, nodeId) => {
        if (outputs.unsolved) return flag(nodeId, `Not simulated: ${outputs.unsolved}`);
        if (outputs.voltages) voltages.set(nodeId, outputs.voltages);
        const node = byId.get(nodeId);
        if (!node) {
          const owner = byId.get(opened.ownerOf.get(nodeId) ?? '');
          if (owner && outputs.simWarning) owner.data.simWarning = outputs.simWarning;
          return;
        }
        node.data.voltages = outputs.voltages;
        if (node.type === 'output') return;
        node.data.current = outputs.current;
        node.data.voltageDrop = outputs.voltageDrop;
        if (outputs.brightness !== undefined) node.data.brightness = outputs.brightness;
        if (outputs.simWarning) node.data.simWarning = outputs.simWarning;
        if (outputs.region) node.data.region = outputs.region;
        if (outputs.vth !== undefined) node.data.vth = outputs.vth;
        if (outputs.cdf) node.data.cdf = outputs.cdf;
      });
    } else if (island.mixed) {
      for (const node of island.nodes) {
        if (isAnalog(node) && !REF_SWITCH_DIGITAL.has(node.type ?? '')) flag(node.id, REF_MIXED_WARNING);
      }
      flagOutputs(island.nodes);
    }
  }
  if (opened.ownerOf.size > 0 && voltages.size > 0) {
    for (const { pins, junctions } of findNets(opened.nodes, opened.edges)) {
      const volts = pins.map(({ nodeId, handle }) => voltages.get(nodeId)?.[terminalOf(handle)]).find((v) => v !== undefined);
      if (volts === undefined) continue;
      for (const id of junctions) {
        const owner = opened.ownerOf.get(id);
        const element = owner === undefined ? undefined : byId.get(owner);
        if (element) element.data.voltages = { ...element.data.voltages, [id.slice(innerId(owner!, '').length)]: volts };
      }
    }
  }
  return result;
}

/** Extract all simulation-visible fields from a node for canonical exact comparison. */
function snapshotNode(node: DigiNode): Record<string, unknown> {
  const { label: _l, techNode: _t, ...rest } = node.data;
  const sortedEntries = Object.entries(JSON.parse(JSON.stringify(rest)) as Record<string, unknown>).sort(([ka], [kb]) =>
    ka.localeCompare(kb)
  );
  return { id: node.id, type: node.type, data: Object.fromEntries(sortedEntries) };
}

/** Compact circuit builder helpers for targeted and randomized tests. */
const mkPart = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, value: 0, ...data },
});

const mkWire = (from: string, to: string): DigiEdge => {
  const [source, sh] = from.split('/');
  const [target, th] = to.split('/');
  const rawGateHandle = /^g/.test(target);
  return {
    id: `${from}>${to}`,
    source,
    sourceHandle: sh ? `s:${sh}` : null,
    target,
    targetHandle: th ? (rawGateHandle ? th : `t:${th}`) : null,
  };
};

const mkPin = (id: string, type: 'INPUT' | 'OUTPUT' | 'BIDIRECTIONAL') => ({
  id,
  label: id,
  type,
  side: 'LEFT' as const,
});

const mkElement = (
  id: string,
  nodes: DigiNode[],
  edges: DigiEdge[],
  pins: CustomComponentDefinition['pins']
): CustomComponentDefinition => ({
  id,
  name: id,
  category: 'My Library',
  pins,
  subcircuit: { nodes, edges },
  symbolShape: 'RECTANGLE',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const mkCell = (id: string, ref: string): DigiNode =>
  mkPart(id, ELEMENT, { value: {}, subcircuitRef: ref });

/** Terminals per part type for full-spectrum randomized circuit generation. */
const FUZZ_TERMS: Record<string, string[]> = {
  input: [''],
  output: [''],
  vdd: ['vdd'],
  vsource: ['pos', 'neg'],
  ground: ['gnd'],
  nmos: ['d', 'g', 's', 'b'],
  pmos: ['d', 'g', 's', 'b'],
  port: ['port'],
  resistor: ['a', 'b'],
  potentiometer: ['a', 'b'],
  analogSwitch: ['a', 'b'],
  led: ['anode', 'cathode'],
  capacitor: ['a', 'b'],
  clockSource: ['out'],
  junction: ['dot'],
  hardware: ['GND', '5V', 'D1'],
  customComponent: [],
};

const FUZZ_BOARD_PINS = [
  { name: 'GND', role: 'ground' as const, side: 'left' as const },
  { name: '5V', role: 'power' as const, side: 'left' as const },
  { name: 'D1', role: 'digital' as const, side: 'right' as const },
];

const FUZZ_FET = { techNode: '180nm' as const, width: 1.2, length: 0.18 };

/** Generate a random circuit drawn from the requested part set and custom element definitions. */
function makeFuzzCircuit(
  rand: () => number,
  size: number,
  types: readonly string[],
  refs: readonly CustomComponentDefinition[]
): { nodes: DigiNode[]; edges: DigiEdge[] } {
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(rand() * items.length)];
  const nodes: DigiNode[] = Array.from({ length: size }, (_, i) => {
    const t = pick(types);
    const id = `${t.endsWith('Gate') ? 'g' : 'n'}${i}`;
    if (t === ELEMENT) return mkCell(id, pick(refs).id);
    const extra: Partial<NodeData> = {
      value: t === 'input' ? Math.round(rand()) : 0,
      ...(t === 'vdd' ? { label: pick(['VDD', 'VDD', 'VCC']) } : {}),
      ...(t === 'vdd' || t === 'vsource'
        ? { param: 5 }
        : t === 'clockSource'
          ? { param: 1 }
          : { param: pick([100, 1000]) }),
      ...(t === 'nmos' || t === 'pmos' ? FUZZ_FET : {}),
      closed: rand() < 0.5,
      percent: 30,
      ...(t === 'hardware'
        ? {
            pins: FUZZ_BOARD_PINS,
            pinConfig: {
              D1: { mode: pick(['blink', 'high', 'pwm'] as const), duty: 40, hz: 1 },
            },
          }
        : {}),
    };
    return mkPart(id, t, extra);
  });

  const endsOf = (node: DigiNode): [string, 'in' | 'out' | 'both'][] => {
    const t = node.type ?? '';
    if (t === 'input') return [['', 'out']];
    if (t === 'output') return [['', 'in']];
    if (t.endsWith('Gate')) {
      return [['', 'out'], ['a', 'in'], ...(t === 'notGate' ? [] : ([['b', 'in']] as [string, 'in'][]))];
    }
    if (t === ELEMENT) {
      const def = refs.find((x) => x.id === node.data.subcircuitRef);
      return (def?.pins ?? []).map((p) => [p.id, p.type === 'INPUT' ? 'in' : p.type === 'OUTPUT' ? 'out' : 'both']);
    }
    return (FUZZ_TERMS[t] ?? []).map((term) => [term, 'both']);
  };

  const edges: DigiEdge[] = [];
  for (let k = 0; k < size * 1.6; k++) {
    const a = pick(nodes);
    const b = pick(nodes);
    if (a === b) continue;
    const endA = endsOf(a);
    const endB = endsOf(b);
    if (endA.length === 0 || endB.length === 0) continue;
    const A = pick(endA);
    const B = pick(endB);
    if (A[1] === 'in' || B[1] === 'out') continue;
    const isGateTarget = b.type?.endsWith('Gate') ?? false;
    edges.push({
      id: `e${k}`,
      source: a.id,
      sourceHandle: A[0] ? `s:${A[0]}` : null,
      target: b.id,
      targetHandle: B[0] ? (isGateTarget ? B[0] : `t:${B[0]}`) : null,
    });
  }
  return { nodes, edges };
}

const FUZZ_GATES = ['andGate', 'orGate', 'notGate', 'nandGate', 'norGate', 'xorGate'];
const FUZZ_SETS: Record<string, string[]> = {
  logic: ['input', 'input', 'output', 'junction', ...FUZZ_GATES],
  transistors: ['input', 'output', 'output', 'junction', 'nmos', 'pmos', 'vdd', 'ground', 'notGate', 'norGate'],
  elements: ['input', 'input', 'output', 'junction', 'notGate', 'norGate', ELEMENT, ELEMENT, 'vdd', 'ground', 'nmos'],
  analog: [
    'vsource', 'vdd', 'ground', 'ground', 'resistor', 'resistor', 'led',
    'analogSwitch', 'potentiometer', 'junction', 'nmos', 'hardware', ELEMENT,
  ],
  all: [
    'input', 'output', 'junction', ...FUZZ_GATES, 'nmos', 'pmos', 'vdd',
    'vsource', 'ground', 'resistor', 'led', 'analogSwitch', 'capacitor', 'hardware', ELEMENT,
  ],
};

/** Number of random circuits per fuzz family (1,500 locally; 500 in CI unless overridden). */
const FUZZ_CIRCUITS =
  Number(process.env.FUZZ_CIRCUITS) || (process.env.CI === 'true' ? 500 : 1500);

/** Seed reusable nested elements for targeted latch/performance tests. */
function seedTestElements(): void {
  const myInv = mkElement(
    'eq-inv',
    [
      mkPart('in', 'input', { value: 0 }),
      mkPart('vdd', 'vdd', { label: 'VDD', param: 5 }),
      mkPart('mp', 'pmos'),
      mkPart('mn', 'nmos'),
      mkPart('gnd', 'ground', { label: 'GND' }),
      mkPart('out', 'output'),
    ],
    [
      mkWire('in', 'mp/g'),
      mkWire('in', 'mn/g'),
      mkWire('vdd/vdd', 'mp/s'),
      mkWire('mp/d', 'out'),
      mkWire('mn/d', 'out'),
      mkWire('mn/s', 'gnd/gnd'),
    ],
    [mkPin('in', 'INPUT'), mkPin('out', 'OUTPUT')]
  );

  const myBuf = mkElement(
    'eq-buf',
    [
      mkPart('in', 'input', { value: 0 }),
      mkCell('i1', 'eq-inv'),
      mkCell('i2', 'eq-inv'),
      mkPart('out', 'output'),
    ],
    [mkWire('in', 'i1/in'), mkWire('i1/out', 'i2/in'), mkWire('i2/out', 'out')],
    [mkPin('in', 'INPUT'), mkPin('out', 'OUTPUT')]
  );

  const myLatch = mkElement(
    'eq-sr',
    [
      mkPart('s', 'input', { value: 0 }),
      mkPart('r', 'input', { value: 0 }),
      mkPart('gnor1', 'norGate', { value: 0 }),
      mkPart('gnor2', 'norGate', { value: 1 }),
      mkPart('q', 'output'),
    ],
    [
      mkWire('r', 'gnor1/a'),
      mkWire('gnor2', 'gnor1/b'),
      mkWire('s', 'gnor2/a'),
      mkWire('gnor1', 'gnor2/b'),
      mkWire('gnor1', 'q'),
    ],
    [mkPin('s', 'INPUT'), mkPin('r', 'INPUT'), mkPin('q', 'OUTPUT')]
  );

  const myLogicBuf = mkElement(
    'eq-logic-buf',
    [
      mkPart('in', 'input', { value: 0 }),
      mkPart('gn1', 'notGate'),
      mkPart('gn2', 'notGate'),
      mkPart('out', 'output'),
    ],
    [mkWire('in', 'gn1/a'), mkWire('gn1', 'gn2/a'), mkWire('gn2', 'out')],
    [mkPin('in', 'INPUT'), mkPin('out', 'OUTPUT')]
  );

  saveElements([myInv, myBuf, myLatch, myLogicBuf]);
}

describe('targeted PR 56 equivalence regressions', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('clock keeps exact PR 56 behaviour when timeSeconds advances', () => {
    const nodes = [mkPart('c', 'clockSource', { param: 1 }), mkPart('o', 'output')];
    const edges = [mkWire('c', 'o')];
    const session = createSimulationSession();
    expect(session(nodes, edges, 0.7).map(snapshotNode)).toEqual(refSimulate(nodes, edges, 0.7).map(snapshotNode));
    expect(simulate(nodes, edges, 0.7).map(snapshotNode)).toEqual(refSimulate(nodes, edges, 0.7).map(snapshotNode));

    const session2 = createSimulationSession();
    let ref = refSimulate(nodes, edges, 0);
    let cur = session2(nodes, edges, 0);
    for (const t of [0.2, 0.4, 0.6, 0.8]) {
      ref = refSimulate(ref, edges, t);
      cur = session2(cur, edges, t);
      expect(cur.map(snapshotNode)).toEqual(ref.map(snapshotNode));
    }
  });

  test('clock inside an element keeps exact PR 56 behaviour when time advances', () => {
    saveElements([
      mkElement('ck', [mkPart('c', 'clockSource', { param: 1 }), mkPart('q', 'output')], [mkWire('c', 'q')], [mkPin('q', 'OUTPUT')]),
    ]);
    const nodes = [mkCell('c', 'ck'), mkPart('o', 'output')];
    const edges = [mkWire('c/q', 'o')];
    const session = createSimulationSession();
    let ref = nodes;
    let cur = nodes;
    for (const t of [0, 0.3, 0.6, 0.9, 1.2, 1.6]) {
      ref = refSimulate(ref, edges, t);
      cur = session(cur, edges, t);
      expect(cur.map(snapshotNode)).toEqual(ref.map(snapshotNode));
    }
  });

  test('two supplies with the same name and different voltages give the warning and are not simulated', () => {
    const nodes = [
      mkPart('v', 'vdd', { label: 'VDD', param: 5 }),
      mkPart('w', 'vdd', { label: 'VDD', param: 3 }),
      mkPart('r', 'resistor', { param: 100 }),
      mkPart('s', 'resistor', { param: 100 }),
      mkPart('m', 'ground'),
    ];
    const edges = [
      mkWire('v/vdd', 'r/a'),
      mkWire('r/b', 'm/gnd'),
      mkWire('w/vdd', 's/a'),
      mkWire('s/b', 'm/gnd'),
    ];
    const session = createSimulationSession();
    const expected = refSimulate(nodes, edges);
    const actual = session(nodes, edges);
    expect(actual.map(snapshotNode)).toEqual(expected.map(snapshotNode));
    expect(actual.some((n) => n.data.notSimulated === true && Boolean(n.data.simWarning))).toBe(true);
  });

  test('two elements with their own VCC on separate circuits match PR 56', () => {
    const mkDiv = (name: string, volts: number): CustomComponentDefinition =>
      mkElement(
        name,
        [mkPart('v', 'vdd', { label: 'VCC', param: volts }), mkPart('r', 'resistor', { param: 1000 }), mkPart('x', 'port')],
        [mkWire('v/vdd', 'r/a'), mkWire('r/b', 'x/port')],
        [mkPin('x', 'BIDIRECTIONAL')]
      );
    saveElements([mkDiv('A', 3), mkDiv('B', 5)]);
    const nodes = [
      mkCell('a', 'A'),
      mkPart('r1', 'resistor', { param: 1000 }),
      mkPart('g1x', 'ground'),
      mkCell('b', 'B'),
      mkPart('r2', 'resistor', { param: 1000 }),
      mkPart('g2x', 'ground'),
    ];
    const edges = [
      mkWire('a/x', 'r1/a'),
      { ...mkWire('r1/b', 'g1x'), targetHandle: 't:gnd' },
      mkWire('b/x', 'r2/a'),
      { ...mkWire('r2/b', 'g2x'), targetHandle: 't:gnd' },
    ];
    const session = createSimulationSession();
    expect(session(nodes, edges).map(snapshotNode)).toEqual(refSimulate(nodes, edges).map(snapshotNode));
  });

  test.each([60, 120])('deep chain of %s gates inside an element with a latch matches PR 56 on first solve', (count) => {
    const chain = Array.from({ length: count }, (_, i) => mkPart(`g${i}`, 'notGate')).reverse();
    saveElements([
      mkElement(
        'deep',
        [mkPart('i', 'input'), ...chain, mkPart('gx', 'norGate'), mkPart('gy', 'norGate'), mkPart('q', 'output')],
        [
          mkWire('i', 'g0/a'),
          ...chain.slice(1).map((_, i) => mkWire(`g${i}`, `g${i + 1}/a`)),
          mkWire(`g${count - 1}`, 'gx/a'),
          mkWire('gy', 'gx/b'),
          mkWire('gx', 'gy/b'),
          mkWire('i', 'gy/a'),
          mkWire('gx', 'q'),
        ],
        [mkPin('i', 'INPUT'), mkPin('q', 'OUTPUT')]
      ),
    ]);
    const nodes = [mkPart('a', 'input', { value: 1 }), mkCell('e', 'deep'), mkPart('o', 'output')];
    const edges = [mkWire('a', 'e/i'), mkWire('e/q', 'o')];
    const session = createSimulationSession();
    let ref = nodes;
    let cur = nodes;
    for (let step = 0; step < 3; step++) {
      ref = refSimulate(ref, edges);
      cur = session(cur, edges);
      expect(cur.map(snapshotNode)).toEqual(ref.map(snapshotNode));
    }
  });

  test('wire to a missing part matches PR 56', () => {
    const n1 = [mkPart('a', 'input', { value: 1 }), mkPart('g', 'andGate'), mkPart('o', 'output')];
    const e1 = [mkWire('a', 'g/a'), mkWire('zz', 'g/b'), mkWire('g', 'o')];
    expect(createSimulationSession()(n1, e1).map(snapshotNode)).toEqual(refSimulate(n1, e1).map(snapshotNode));

    const n2 = [mkPart('g', 'notGate'), mkPart('o', 'output')];
    const e2 = [mkWire('zz', 'g/a'), mkWire('g', 'o')];
    expect(createSimulationSession()(n2, e2).map(snapshotNode)).toEqual(refSimulate(n2, e2).map(snapshotNode));
  });

  test('a part manually given a wrong level is recomputed accurately', () => {
    const nodes = [mkPart('a', 'input', { value: 1 }), mkPart('g', 'notGate'), mkPart('o', 'output')];
    const edges = [mkWire('a', 'g/a'), mkWire('g', 'o')];
    const session = createSimulationSession();
    const settled = session(nodes, edges);
    const tweaked = settled.map((x) => ({ ...x, data: { ...x.data, value: x.id === 'o' ? 1 : x.data.value } }));
    expect(session(tweaked, edges).map(snapshotNode)).toEqual(refSimulate(tweaked, edges).map(snapshotNode));
  });

  test('ring oscillator inside an element matches PR 56', () => {
    saveElements([
      mkElement(
        'ring',
        [mkPart('en', 'input'), mkPart('g1', 'nandGate'), mkPart('g2', 'notGate'), mkPart('g3', 'notGate'), mkPart('q', 'output')],
        [mkWire('en', 'g1/a'), mkWire('g3', 'g1/b'), mkWire('g1', 'g2/a'), mkWire('g2', 'g3/a'), mkWire('g3', 'q')],
        [mkPin('en', 'INPUT'), mkPin('q', 'OUTPUT')]
      ),
    ]);
    const nodes = [mkPart('i', 'input', { value: 1 }), mkCell('e', 'ring'), mkPart('o', 'output')];
    const edges = [mkWire('i', 'e/en'), mkWire('e/q', 'o')];
    expect(createSimulationSession()(nodes, edges).map(snapshotNode)).toEqual(refSimulate(nodes, edges).map(snapshotNode));
  });

  test('matches PR 56 through Set/Hold/Reset cycles on top-level and nested SR latches', () => {
    seedTestElements();
    const nodes: DigiNode[] = [
      mkPart('s', 'input', { value: 0 }),
      mkPart('r', 'input', { value: 1 }),
      mkPart('gnorQ', 'norGate', { value: 0 }),
      mkPart('gnorQb', 'norGate', { value: 1 }),
      mkPart('outQ', 'output'),
      mkPart('outQb', 'output'),
      mkCell('srCell', 'eq-sr'),
      mkPart('outCellQ', 'output'),
      mkPart('gunconn', 'andGate'),
      mkPart('outFloat', 'output'),
    ];
    const edges: DigiEdge[] = [
      mkWire('r', 'gnorQ/a'),
      mkWire('gnorQb', 'gnorQ/b'),
      mkWire('s', 'gnorQb/a'),
      mkWire('gnorQ', 'gnorQb/b'),
      mkWire('gnorQ', 'outQ'),
      mkWire('gnorQb', 'outQb'),
      mkWire('s', 'srCell/s'),
      mkWire('r', 'srCell/r'),
      mkWire('srCell/q', 'outCellQ'),
      mkWire('gunconn', 'outFloat'),
    ];
    const session = createSimulationSession();
    const sequence: [number, number][] = [[0, 1], [0, 0], [1, 0], [0, 0], [0, 1], [0, 0], [1, 0]];
    let ref = nodes;
    let cur = nodes;
    for (const [sVal, rVal] of sequence) {
      const drive = (arr: DigiNode[]): DigiNode[] =>
        arr.map((n) =>
          n.id === 's'
            ? { ...n, data: { ...n.data, value: sVal } }
            : n.id === 'r'
              ? { ...n, data: { ...n.data, value: rVal } }
              : n
        );
      ref = refSimulate(drive(ref), edges, 0);
      cur = session(drive(cur), edges, 0);
      expect(cur.map(snapshotNode)).toEqual(ref.map(snapshotNode));
    }
    expect(cur.find((n) => n.id === 'outQ')?.data.value).toBe(1);
    expect(cur.find((n) => n.id === 'outCellQ')?.data.value).toBe(1);
  });

  test('independent callers (such as solveFor truth table) do not wipe a canvas session', () => {
    const nodes = [mkPart('a', 'input', { value: 0 }), mkPart('g', 'notGate'), mkPart('o', 'output')];
    const edges = [mkWire('a', 'g/a'), mkWire('g', 'o')];
    const canvasSession = createSimulationSession();
    const settled = canvasSession(nodes, edges, 0);

    // Truth table / solveFor runs on another input combination in between canvas frames.
    const reading = solveFor({ nodes: settled, edges }, new Map([['a', 1]]));
    expect(reading.get('o')).toEqual({ kind: 'level', level: 0 });

    // A visual-only drag on the canvas still hits its own warm session cache (same array ref).
    const dragged = settled.map((n, idx) =>
      idx === 0 ? { ...n, position: { x: 40, y: 20 } } : n
    );
    expect(canvasSession(dragged, edges, 0)).toBe(dragged);
  });
});

describe('randomized PR 56 equivalence across all circuit kinds', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test.each(Object.keys(FUZZ_SETS))('0 differences over %s fuzz circuits with multi-step edits', (name) => {
    const diffs: string[] = [];
    for (let seed = 1; seed <= FUZZ_CIRCUITS; seed++) {
      const rand = mulberry32(seed * 7919);
      const refs: CustomComponentDefinition[] = [];
      const inner =
        name === 'analog' || name === 'all'
          ? ['input', 'output', 'vdd', 'ground', 'port', 'resistor', 'nmos', 'notGate']
          : ['input', 'input', 'output', 'vdd', 'ground', 'nmos', 'pmos', 'norGate', 'notGate', 'nandGate'];
      for (let k = 0; k < 3; k++) {
        const sub = makeFuzzCircuit(
          rand,
          7,
          k === 2 && refs.length > 0 ? [...inner, ELEMENT] : inner,
          refs
        );
        const pins = sub.nodes
          .filter((n) => ['input', 'output', 'vdd', 'ground', 'port'].includes(n.type ?? '') && rand() < 0.8)
          .map((n) => mkPin(n.id, n.type === 'output' ? 'OUTPUT' : n.type === 'port' ? 'BIDIRECTIONAL' : 'INPUT'));
        refs.push(mkElement(`el${k}`, sub.nodes, sub.edges, pins));
      }
      saveElements(refs);
      const session = createSimulationSession();

      const { nodes, edges } = makeFuzzCircuit(rand, 4 + Math.floor(rand() * 14), FUZZ_SETS[name], refs);
      let ref = refSimulate(nodes, edges, 0);
      let cur = session(nodes, edges, 0);

      for (let step = 0; step < 6; step++) {
        const sRef = ref.map(snapshotNode);
        const sCur = cur.map(snapshotNode);
        if (JSON.stringify(sRef) !== JSON.stringify(sCur)) {
          const i = sRef.findIndex((x, idx) => JSON.stringify(x) !== JSON.stringify(sCur[idx]));
          diffs.push(
            `${name} seed ${seed} step ${step} ${ref[i]?.type} ${ref[i]?.id}\n  old=${JSON.stringify(sRef[i])}\n  new=${JSON.stringify(sCur[i])}`
          );
          break;
        }
        const pickIdx = Math.floor(rand() * nodes.length);
        const mutate = (arr: DigiNode[]): DigiNode[] =>
          arr.map((n, idx) => {
            if (idx !== pickIdx) return n;
            if (n.type === 'input') return { ...n, data: { ...n.data, value: n.data.value === 1 ? 0 : 1 } };
            if (n.type === 'analogSwitch') return { ...n, data: { ...n.data, closed: !n.data.closed } };
            if (n.type === 'resistor') return { ...n, data: { ...n.data, param: (n.data.param ?? 100) + 50 } };
            return n;
          });
        ref = refSimulate(mutate(ref), edges, 0);
        cur = session(mutate(cur), edges, 0);
      }
    }
    expect(diffs).toEqual([]);
  }, 60000);

  test('0 differences over blinking-board circuits with time advancing', () => {
    const boardTypes = [
      ...FUZZ_SETS.all.filter((t) => t !== 'nmos' && t !== 'pmos' && t !== ELEMENT),
      'hardware',
      'hardware',
    ];
    const diffs: string[] = [];
    for (let seed = 1; seed <= FUZZ_CIRCUITS; seed++) {
      const rand = mulberry32(seed * 104729);
      saveElements([]);
      const session = createSimulationSession();
      const { nodes, edges } = makeFuzzCircuit(rand, 4 + Math.floor(rand() * 14), boardTypes, []);
      let ref = nodes;
      let cur = nodes;
      for (let step = 0; step < 6; step++) {
        const t = step * 0.37;
        ref = refSimulate(ref, edges, t);
        cur = session(cur, edges, t);
        const sRef = ref.map(snapshotNode);
        const sCur = cur.map(snapshotNode);
        if (JSON.stringify(sRef) !== JSON.stringify(sCur)) {
          const i = sRef.findIndex((x, idx) => JSON.stringify(x) !== JSON.stringify(sCur[idx]));
          diffs.push(`time seed ${seed} step ${step} ${ref[i]?.id}`);
          break;
        }
      }
    }
    expect(diffs).toEqual([]);
  }, 60000);
});

describe('performance invariants (fail without optimization)', () => {
  beforeEach(() => {
    localStorage.clear();
    seedTestElements();
  });

  test('simulation session preserves object references for all untouched pure-logic nodes on input flip and visual drag', () => {
    // Build 100 independent 5-node pure-logic islands (500 nodes total)
    const nodes: DigiNode[] = [];
    const edges: DigiEdge[] = [];
    for (let i = 0; i < 100; i++) {
      nodes.push(
        { id: `in_${i}`, type: 'input', position: { x: 0, y: i * 100 }, data: { label: `A${i}`, value: 0 } },
        { id: `g1_${i}`, type: 'notGate', position: { x: 100, y: i * 100 }, data: { label: `G1_${i}`, value: 0 } },
        { id: `g2_${i}`, type: 'andGate', position: { x: 200, y: i * 100 }, data: { label: `G2_${i}`, value: 0 } },
        { id: `cc_${i}`, type: ELEMENT, position: { x: 300, y: i * 100 }, data: { label: `C${i}`, value: {}, subcircuitRef: 'eq-logic-buf' } },
        { id: `out_${i}`, type: 'output', position: { x: 400, y: i * 100 }, data: { label: `Y${i}`, value: 0 } }
      );
      edges.push(
        { id: `e1_${i}`, source: `in_${i}`, target: `g1_${i}` },
        { id: `e2_${i}`, source: `g1_${i}`, target: `g2_${i}`, targetHandle: 'a' },
        { id: `e3_${i}`, source: `g1_${i}`, target: `g2_${i}`, targetHandle: 'b' },
        { id: `e4_${i}`, source: `g2_${i}`, target: `cc_${i}`, targetHandle: 't:in' },
        { id: `e5_${i}`, source: `cc_${i}`, sourceHandle: 's:out', target: `out_${i}` }
      );
    }

    const session = createSimulationSession();
    const settled = session(nodes, edges, 0);

    // 1. Visual-only change (dragging node 0): session must return exact same array reference
    const dragged = settled.map((n, idx) =>
      idx === 0 ? { ...n, position: { x: n.position.x + 50, y: n.position.y + 20 } } : n
    );
    expect(session(dragged, edges, 0)).toBe(dragged);

    // 2. Flipping input 0: all 495 nodes in islands 1..99 must keep their EXACT object reference
    const flippedInput = dragged.map((n) =>
      n.id === 'in_0' ? { ...n, data: { ...n.data, value: 1 } } : n
    );
    const afterFlip = session(flippedInput, edges, 0);
    expect(afterFlip.find((n) => n.id === 'out_0')?.data.value).toBe(0);
    for (let idx = 5; idx < afterFlip.length; idx++) {
      expect(afterFlip[idx]).toBe(flippedInput[idx]);
    }
  });

  test('simulation session updates only the reachable cone inside a single connected circuit', () => {
    const nodes: DigiNode[] = [
      { id: 'inA', type: 'input', position: { x: 0, y: 0 }, data: { label: 'A', value: 0 } },
      { id: 'a1', type: 'notGate', position: { x: 100, y: 0 }, data: { label: 'A1', value: 0 } },
      { id: 'a2', type: 'notGate', position: { x: 200, y: 0 }, data: { label: 'A2', value: 0 } },
      { id: 'a3', type: 'notGate', position: { x: 300, y: 0 }, data: { label: 'A3', value: 0 } },
      { id: 'inB', type: 'input', position: { x: 0, y: 200 }, data: { label: 'B', value: 0 } },
      { id: 'b1', type: 'notGate', position: { x: 100, y: 200 }, data: { label: 'B1', value: 0 } },
      { id: 'merge', type: 'xorGate', position: { x: 400, y: 100 }, data: { label: 'M', value: 0 } },
      { id: 'out', type: 'output', position: { x: 520, y: 100 }, data: { label: 'Y', value: 0 } },
    ];
    const edges: DigiEdge[] = [
      { id: 'e1', source: 'inA', target: 'a1' },
      { id: 'e2', source: 'a1', target: 'a2' },
      { id: 'e3', source: 'a2', target: 'a3' },
      { id: 'e4', source: 'a3', target: 'merge', targetHandle: 'a' },
      { id: 'e5', source: 'inB', target: 'b1' },
      { id: 'e6', source: 'b1', target: 'merge', targetHandle: 'b' },
      { id: 'e7', source: 'merge', target: 'out' },
    ];

    const session = createSimulationSession();
    const settled = session(nodes, edges, 0);
    const flipB = settled.map((n) => (n.id === 'inB' ? { ...n, data: { ...n.data, value: 1 } } : n));
    const after = session(flipB, edges, 0);

    expect(after.map(snapshotNode)).toEqual(refSimulate(flipB, edges, 0).map(snapshotNode));
    for (const untouchedId of ['inA', 'a1', 'a2', 'a3']) {
      expect(after.find((n) => n.id === untouchedId)).toBe(flipB.find((n) => n.id === untouchedId));
    }
    expect(after.find((n) => n.id === 'out')?.data.value).toBe(1);
  });

  test('drawnWires reuses edge references for unaffected wires and returns same array on drag', () => {
    const nodes: DigiNode[] = [
      { id: 'a1', type: 'input', position: { x: 0, y: 0 }, data: { label: 'A1', value: 0 } },
      { id: 'y1', type: 'output', position: { x: 200, y: 0 }, data: { label: 'Y1', value: 0 } },
      { id: 'a2', type: 'input', position: { x: 0, y: 100 }, data: { label: 'A2', value: 1 } },
      { id: 'y2', type: 'output', position: { x: 200, y: 100 }, data: { label: 'Y2', value: 1 } },
    ];
    const edges: DigiEdge[] = [
      { id: 'w1', source: 'a1', target: 'y1' },
      { id: 'w2', source: 'a2', target: 'y2' },
    ];
    const cache: DrawnWiresCache = { edges: [], byId: new Map() };
    const first = drawnWires(nodes, edges, undefined, cache);

    const movedNodes = nodes.map((n, i) => (i === 0 ? { ...n, position: { x: 50, y: 50 } } : n));
    const afterDrag = drawnWires(movedNodes, edges, undefined, cache);
    expect(afterDrag).toBe(first);

    const flippedNodes = movedNodes.map((n) =>
      n.id === 'a1' || n.id === 'y1' ? { ...n, data: { ...n.data, value: 1 } } : n
    );
    const afterFlip = drawnWires(flippedNodes, edges, undefined, cache);
    expect(afterFlip[0]).not.toBe(first[0]);
    expect(afterFlip[0].animated).toBe(true);
    expect(afterFlip[1]).toBe(first[1]);
  });

  test('buildAllNetlists matches per-circuit buildNetlist and avoids per-edge localStorage reads', () => {
    const nodes: DigiNode[] = [];
    const edges: DigiEdge[] = [];
    for (let i = 0; i < 40; i++) {
      nodes.push(
        { id: `in_${i}`, type: 'input', position: { x: 0, y: i * 80 }, data: { label: `A${i}`, value: 0 } },
        { id: `j_${i}`, type: 'junction', position: { x: 80, y: i * 80 }, data: { label: '' } },
        { id: `cc_${i}`, type: ELEMENT, position: { x: 160, y: i * 80 }, data: { label: `Buf${i}`, value: {}, subcircuitRef: 'eq-buf' } },
        { id: `out_${i}`, type: 'output', position: { x: 300, y: i * 80 }, data: { label: `Y${i}`, value: 0 } }
      );
      edges.push(
        { id: `e1_${i}`, source: `in_${i}`, target: `j_${i}`, targetHandle: 't:dot' },
        { id: `e2_${i}`, source: `j_${i}`, sourceHandle: 's:dot', target: `cc_${i}`, targetHandle: 't:in' },
        { id: `e3_${i}`, source: `cc_${i}`, sourceHandle: 's:out', target: `out_${i}` }
      );
    }

    const expected = findCircuits(nodes, edges).map((c) => buildNetlist(c, nodes, edges));
    const spy = jest.spyOn(Storage.prototype, 'getItem');
    spy.mockClear();
    const actual = buildAllNetlists(nodes, edges);
    const storageCalls = spy.mock.calls.length;
    spy.mockRestore();

    expect(actual).toEqual(expected);
    expect(storageCalls).toBeLessThanOrEqual(50);
  });
});
