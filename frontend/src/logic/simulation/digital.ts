/**
 * @file digital.ts
 * @description Digital circuit evaluation - Relaxation algorithm propagates 0/1/Z/X
 * logic values gate-by-gate until stable, resolving feedback loops and latches.
 * Supports hierarchical subcircuit evaluation via customComponents and
 * switch-level CMOS transistor networks (NMOS/PMOS + supplies) so hand-wired
 * transistor gates simulate to the correct truth table.
 */

import type { DigiEdge, DigiNode } from '../../types';
import { evaluateGate } from './evaluateGate';
import { electricalEdges, findNets } from '../wiring/nets';
import { isJunction, pinRole, terminalOf } from '../wiring/pins';
import { normalizeTerminal, solveSwitchNets } from './switchLevel';
import type { SwitchValue } from './switchLevel';

export type SimulateCircuit = (
  currentNodes: DigiNode[],
  currentEdges: DigiEdge[],
  timeSeconds?: number
) => DigiNode[];

const NO_EDGES: readonly DigiEdge[] = [];

type CustomComponentDefinition = import('../../types').CustomComponentDefinition;
type SubcircuitOutputs = Record<string, number | string>;

/**
 * Parsed `customComponents` library, reused while the stored JSON string is
 * unchanged. Hierarchical circuits re-enter the simulator once per cell
 * instance per relaxation pass, and every entry used to re-parse the whole
 * library. The definitions are treated as read-only.
 */
let libraryRaw: string | null = null;
let libraryDefs: CustomComponentDefinition[] = [];
/** Subcircuit results for the current library string, keyed by cell + inputs. */
let subcircuitMemo = new Map<string, SubcircuitOutputs>();
/** Cells (by id) whose subcircuit contains a clock, directly or nested. */
let clockedCells = new Map<string, boolean>();
const MAX_MEMO_ENTRIES = 10000;

const loadCustomComponents = (): CustomComponentDefinition[] => {
  try {
    const raw = localStorage.getItem('customComponents');
    if (!raw) return [];
    if (raw !== libraryRaw) {
      libraryDefs = JSON.parse(raw);
      libraryRaw = raw;
      subcircuitMemo = new Map();
      clockedCells = new Map();
    }
    return libraryDefs;
  } catch (e) {
    console.warn('Failed to load customComponents for simulation');
    return [];
  }
};

/** True when a cell's behaviour depends on the simulation clock. */
const cellUsesClock = (
  defs: CustomComponentDefinition[],
  ref: string,
  seen: Set<string> = new Set()
): boolean => {
  const known = clockedCells.get(ref);
  if (known !== undefined) return known;
  if (seen.has(ref)) return false;
  seen.add(ref);
  const def = defs.find((c) => c.id === ref);
  const uses = !!def && def.subcircuit.nodes.some(
    (n) =>
      n.type === 'clock' ||
      n.type === 'clockSource' ||
      (n.type === 'customComponent' && !!n.data.subcircuitRef && cellUsesClock(defs, n.data.subcircuitRef, seen))
  );
  // A negative answer reached through a cycle guard may be incomplete, so only
  // cache positives and top-level answers.
  if (uses || seen.size === 1) clockedCells.set(ref, uses);
  return uses;
};

/**
 * Level of a wire with several drivers. Two that disagree fight, and neither wins.
 * @param levels - Level of each driver
 * @returns The common level, 'X' for a conflict, or 'Z' without a driver
 */
const joinLevels = (levels: (number | string)[]): number | string => {
  const driven = Array.from(new Set(levels.filter((level) => level !== 'Z')));
  return driven.length === 0 ? 'Z' : driven.length === 1 ? driven[0] : 'X';
};

/** Level a part puts on one of its outputs. */
const levelAt = (node: DigiNode, handle: string | null | undefined): number | string => {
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
export const runSimulation: SimulateCircuit = (currentNodes, currentEdges, timeSeconds = 0) => {
  return runSimulationWithCycleGuard(currentNodes, currentEdges, timeSeconds, new Set());
};

/**
 * Relaxation evaluation loop with cycle detection for hierarchical subcircuits.
 * @param currentNodes - Array of circuit nodes to evaluate
 * @param currentEdges - Array of circuit edges defining connections
 * @param timeSeconds - Simulation elapsed time in seconds
 * @param visitedSubcircuits - Set of visited subcircuit IDs to guard against recursion cycles
 * @returns Array of evaluated nodes with updated states
 */
const runSimulationWithCycleGuard = (
  currentNodes: DigiNode[],
  currentEdges: DigiEdge[],
  timeSeconds: number,
  visitedSubcircuits: Set<string>
): DigiNode[] => {
  const newNodes: DigiNode[] = currentNodes.map((node) => ({
    ...node,
    data: { ...node.data },
  }));
  const nodeMap = new Map<string, DigiNode>(newNodes.map((node) => [node.id, node]));

  // Index incoming edges once per run (O(E)) instead of rescanning every edge
  // for every node on every relaxation pass. Each list keeps edge order and is
  // sorted by handle name ('a', 'b', 'c', ...) or index, exactly as before.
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

  let changed = true;
  let iterations = 0;
  const MAX_ITERATIONS = 50; // Enough to settle combinational loops and latches

  // Initialize clock nodes (legacy 'clock' and current 'clockSource').
  for (const node of newNodes) {
    if (node.type === 'clock' || node.type === 'clockSource') {
      const freq = Number(node.data.param) || 1;
      const period = 1 / freq;
      node.data.value = (timeSeconds % period) < (period / 2) ? 1 : 0;
    }
  }

  const customComponents = loadCustomComponents();

  while (changed && iterations < MAX_ITERATIONS) {
    changed = false;
    iterations++;

    for (const node of newNodes) {
      if (node.type === 'input' || node.type === 'clock' || node.type === 'clockSource' || node.type === 'vsource' || node.type === 'ground' || node.type === 'resistor' || node.type === 'potentiometer' || node.type === 'analogSwitch' || node.type === 'nmos' || node.type === 'pmos' || isJunction(node)) {
        continue;
      }

      const incomingEdges = incomingByTarget.get(node.id) ?? NO_EDGES;

      // One level per input pin. Wires without a pin name each count as their own input.
      const levelsByPin = new Map<string | DigiEdge, (number | string)[]>();
      for (const edge of incomingEdges) {
        const src = nodeMap.get(edge.source);
        const pin = node.type === 'output' ? '' : edge.targetHandle ?? edge;
        levelsByPin.set(pin, [...(levelsByPin.get(pin) ?? []), src ? levelAt(src, edge.sourceHandle) : 'Z']);
      }
      const inputs = Array.from(levelsByPin.values(), joinLevels);

      // Update input port indicators for gate visual shell
      const edgeA = incomingEdges.find((e) => e.targetHandle === 'a') || incomingEdges[0];
      const edgeB = incomingEdges.find((e) => e.targetHandle === 'b') || incomingEdges[1];
      let valA: number | string = 0;
      let valB: number | string = 0;

      if (edgeA) {
        const srcA = nodeMap.get(edgeA.source);
        if (srcA) {
          if (srcA.type === 'customComponent' && typeof srcA.data.value === 'object' && srcA.data.value !== null) {
             const outputPinId = edgeA.sourceHandle?.replace('s:', '');
             valA = outputPinId ? ((srcA.data.value as Record<string, number | string>)[outputPinId] ?? 0) : 0;
          } else {
             valA = srcA.data.value !== undefined ? srcA.data.value as string | number : 0;
          }
        }
      }
      
      if (edgeB) {
        const srcB = nodeMap.get(edgeB.source);
        if (srcB) {
          if (srcB.type === 'customComponent' && typeof srcB.data.value === 'object' && srcB.data.value !== null) {
             const outputPinId = edgeB.sourceHandle?.replace('s:', '');
             valB = outputPinId ? ((srcB.data.value as Record<string, number | string>)[outputPinId] ?? 0) : 0;
          } else {
             valB = srcB.data.value !== undefined ? srcB.data.value as string | number : 0;
          }
        }
      }

      node.data.inputA = valA === 1 ? 1 : 0;
      node.data.a = valA === 1 ? 1 : 0;
      node.data.inputB = valB === 1 ? 1 : 0;
      node.data.b = valB === 1 ? 1 : 0;

      let newVal: number | string | Record<string, number | string> = 0;

      if (node.type === 'output' || node.type === 'led') {
        newVal = inputs.length > 0 ? inputs[0] : 'Z';
      } else if (node.type === 'customComponent' && node.data.subcircuitRef) {
        if (visitedSubcircuits.has(node.data.subcircuitRef)) {
          // cycle freeze guard
          newVal = node.data.value || {};
        } else {
          const def = customComponents.find(c => c.id === node.data.subcircuitRef);
          if (def) {
            // Subcircuit definitions are read-only: runSimulation copies every
            // node it evaluates, so only the pin-driven input nodes get a
            // fresh copy below instead of deep-cloning the whole subcircuit.
            const internalInputNodes = def.subcircuit.nodes.filter(n => n.type === 'input');
            const newVisited = new Set(visitedSubcircuits);
            newVisited.add(node.data.subcircuitRef);

            // Handles look like "t:<pin id>".
            const pinValues = new Map<DigiNode, number | string>();
            let memoable = true;
            for (const edge of incomingEdges) {
              const pinId = edge.targetHandle?.replace('t:', '');
              const src = nodeMap.get(edge.source);
              let val: number | string = 'Z';
              if (src) {
                if (src.type === 'customComponent' && typeof src.data.value === 'object' && src.data.value !== null) {
                  const outId = edge.sourceHandle?.replace('s:', '');
                  val = outId ? ((src.data.value as Record<string, number | string>)[outId] ?? 'Z') : 'Z';
                } else {
                  val = (src.data.value as string | number) ?? 'Z';
                }
              }
              if (typeof val !== 'number' && typeof val !== 'string') memoable = false;
              // A cell's input node carries the pin id as its own id or as its label.
              const internalIn = internalInputNodes.find(n => n.id === pinId || n.data.label === pinId);
              if (internalIn) {
                pinValues.set(internalIn, val);
              }
            }

            // The nested run is a pure function of the library, the cell, its
            // pin values, the clock (only when the cell contains one) and the
            // cycle-guard set, so identical calls share one result.
            let memoKey = '';
            if (memoable) {
              const ref = node.data.subcircuitRef;
              const parts: string[] = [ref, Array.from(newVisited).join('\u0001'), cellUsesClock(customComponents, ref) ? String(timeSeconds) : ''];
              pinValues.forEach((val, internalIn) => parts.push(`${internalIn.id}\u0002${typeof val}\u0002${val}`));
              memoKey = parts.join('\u0000');
            }
            const memoized = memoable ? subcircuitMemo.get(memoKey) : undefined;
            let outputs: SubcircuitOutputs;
            if (memoized) {
              outputs = { ...memoized };
            } else {
              const internalNodes = def.subcircuit.nodes.map((n) =>
                pinValues.has(n) ? { ...n, data: { ...n.data, value: pinValues.get(n) } } : n
              ) as DigiNode[];

              const simulatedInternal = runSimulationWithCycleGuard(internalNodes, def.subcircuit.edges, timeSeconds, newVisited);

              // Map internal outputs back to external output pins
              const internalOutputNodes = simulatedInternal.filter(n => n.type === 'output');
              outputs = {};
              for (const outPin of def.pins.filter(p => p.type === 'OUTPUT')) {
                const internalOut = internalOutputNodes.find(n => n.id === outPin.id || n.data.label === outPin.id);
                if (internalOut) {
                  outputs[outPin.id] = (internalOut.data.value as string | number) ?? 'Z';
                } else {
                  outputs[outPin.id] = 'Z';
                }
              }
              if (memoable) {
                if (subcircuitMemo.size >= MAX_MEMO_ENTRIES) subcircuitMemo.clear();
                subcircuitMemo.set(memoKey, { ...outputs });
              }
            }
            newVal = outputs;
          } else {
             newVal = node.data.value || {};
          }
        }
      } else {
        const oldVal = node.data.value as number | string | undefined;
        newVal = evaluateGate(node.type, inputs as (string | number)[], oldVal as string | number | undefined);
      }

      const oldVal = node.data.value;
      let isDifferent = false;
      if (typeof newVal === 'object' && typeof oldVal === 'object' && newVal !== null && oldVal !== null) {
        for (const k of Object.keys(newVal)) {
          if (newVal[k] !== oldVal[k]) isDifferent = true;
        }
      } else if (newVal !== oldVal) {
        isDifferent = true;
      }

      if (isDifferent) {
        node.data.value = newVal;
        changed = true;
      }
    }
  }

  // Switch-level CMOS pass: hand-wired NMOS/PMOS + supplies resolve to
  // digital levels on output probes. Pure gate circuits are untouched.
  let solved = new Map<string, SwitchValue>();
  if (newNodes.some((n) => n.type === 'nmos' || n.type === 'pmos')) {
    try {
      const liveMap = new Map<string, DigiNode>(newNodes.map((node) => [node.id, node]));
      solved = solveSwitchNets(newNodes, wires, liveMap);
      for (const node of newNodes) {
        if (node.type !== 'output') continue;
        const sw = solved.get(`${node.id}`);
        if (sw === 'Z') {
          // Only a probe on a transistor floats; on a gate, the gate pass has the answer.
          const onTransistor = wires.some(({ source, target }) => {
            if (source !== node.id && target !== node.id) return false;
            const other = nodeMap.get(source === node.id ? target : source)?.type;
            return other === 'nmos' || other === 'pmos';
          });
          if (onTransistor) node.data.value = 'Z';
        } else if (sw !== undefined) {
          node.data.value = sw;
        }
      }
    } catch (e) {
      console.warn('Switch-level solve failed, keeping gate results');
    }
  }

  // A junction shows the level of its wire.
  if (newNodes.some(isJunction)) {
    for (const { pins, junctions } of findNets(currentNodes, currentEdges)) {
      if (junctions.length === 0) continue;
      const [first] = pins;
      const drivers = pins.filter((pin) => pinRole(nodeMap.get(pin.nodeId)!, pin) === 'out');
      const level =
        drivers.length > 0
          ? joinLevels(drivers.map((pin) => levelAt(nodeMap.get(pin.nodeId)!, pin.handle)))
          : first && solved.get(`${first.nodeId}/${normalizeTerminal(first.handle)}`);
      for (const id of junctions) nodeMap.get(id)!.data.value = level;
    }
  }

  return newNodes;
};
