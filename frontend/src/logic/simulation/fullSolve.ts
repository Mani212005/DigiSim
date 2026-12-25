/**
 * @file fullSolve.ts
 * @description Exact whole-canvas simulation pass combining digital relaxation,
 * element expansion, island partitioning, MNA DC analog solving, mixed-domain
 * warnings, and output voltage reporting. Preserves original node object references
 * whenever a node's simulation-visible data is unchanged.
 */

import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { ELEMENT, innerId, openAll } from '../library/elements';
import type { OpenedCircuit } from '../library/elements';
import { electricalCircuit, findNets } from '../wiring/nets';
import { terminalOf } from '../wiring/pins';
import { runSimulationWithStatus } from './digital';
import { ANALOG_TYPES, partitionIslands } from './islands';
import { solveAnalogIsland } from './mna';

/** Parts that can be drawn but that no solver has a model for. */
const PARTS_WITHOUT_MODEL: ReadonlyMap<string, string> = new Map([
  ['capacitor', 'a capacitor'],
  ['inductor', 'an inductor'],
  ['bjtNpn', 'an NPN transistor'],
  ['bjtPnp', 'a PNP transistor'],
]);

const MIXED_ISLAND_WARNING =
  'Analog parts can’t drive gates yet — connect them via board pins (coming in S3)';

/** Readings that belong to one solve and are dropped before the next. */
export const READINGS = [
  'current',
  'voltageDrop',
  'voltages',
  'brightness',
  'region',
  'vth',
  'simWarning',
  'notSimulated',
] as const;

/** Switch-level CMOS nodes are digital, never mixed-warning analog parts. */
const SWITCH_DIGITAL_TYPES: ReadonlySet<string> = new Set([
  'nmos',
  'pmos',
  'subckt',
  'vsource',
  'vdd',
  'ground',
  'clockSource',
  'port',
]);

/**
 * Whether two simulation results of the same part differ in anything on show.
 * @param a - Node data before
 * @param b - Node data after
 * @returns True when the canvas has to redraw the part
 */
export function readingsDiffer(a: NodeData, b: NodeData): boolean {
  return (
    a.value !== b.value ||
    a.memory !== b.memory ||
    READINGS.some((key) =>
      key === 'voltages' ? JSON.stringify(a.voltages) !== JSON.stringify(b.voltages) : a[key] !== b[key]
    )
  );
}

/**
 * Check whether two node data objects have identical simulation-written fields.
 * @param orig - Original node data
 * @param next - Newly computed node data
 * @returns True when the original node object can be reused safely
 */
export function sameSimulatedData(orig: NodeData, next: NodeData): boolean {
  if (orig === next) return true;
  return (
    !readingsDiffer(orig, next) &&
    orig.inputA === next.inputA &&
    orig.inputB === next.inputB &&
    orig.a === next.a &&
    orig.b === next.b &&
    JSON.stringify(orig.cdf) === JSON.stringify(next.cdf)
  );
}

/**
 * Check whether a node has any stale analog solver reading field set on its data.
 * @param node - Candidate node
 * @returns True if any READINGS key is defined on node.data
 */
export function hasAnyReading(node: DigiNode): boolean {
  for (const key of READINGS) {
    if (node.data[key] !== undefined) return true;
  }
  return false;
}

/**
 * Strip previous analog solver readings from a node, cloning only if a reading was present.
 * @param node - Node to clean
 * @returns Cleaned node (same reference if no reading was present)
 */
export function stripReadings(node: DigiNode): DigiNode {
  if (!hasAnyReading(node)) return node;
  const nextData: NodeData = { ...node.data };
  for (const key of READINGS) delete nextData[key];
  return { ...node, data: nextData };
}

/**
 * Run the exact whole-canvas simulation (digital pass at t=0, followed by element
 * opening and MNA analog/mixed/unmodelled solving at timeSeconds) while preserving
 * original node references for untouched parts.
 *
 * @param nodes - Canvas nodes (never mutated in place)
 * @param edges - Canvas edges
 * @param timeSeconds - Simulation clock for analog blinking hardware boards
 * @returns Solved nodes array and whether the digital pass remained unsettled
 */
export function fullSimulateWithStatus(
  nodes: DigiNode[],
  edges: DigiEdge[],
  timeSeconds = 0
): { nodes: DigiNode[]; unsettled: boolean } {
  const unsettledOut = { value: false };
  // Digital pass always runs at t=0 to preserve exact PR 54 / PR 56 clock semantics.
  const digitalResult = runSimulationWithStatus(nodes, edges, 0, unsettledOut);

  const opened = openAll({ nodes, edges });
  const circuit = electricalCircuit(opened.nodes, opened.edges);

  const working: DigiNode[] = digitalResult.slice();
  const owned = new Uint8Array(working.length);
  const indexById = new Map<string, number>();
  for (let i = 0; i < working.length; i++) {
    if (working[i] !== nodes[i]) owned[i] = 1;
    indexById.set(working[i].id, i);
  }

  /** Return a safely mutable node for index i, cloning before mutating caller data. */
  const mutableAt = (i: number): DigiNode => {
    if (!owned[i]) {
      const orig = working[i];
      working[i] = { ...orig, data: { ...orig.data } };
      owned[i] = 1;
    }
    return working[i];
  };

  /** Return a safely mutable node by canvas id, if present. */
  const mutableById = (id: string): DigiNode | undefined => {
    const idx = indexById.get(id);
    return idx === undefined ? undefined : mutableAt(idx);
  };

  // Drop the last solve's readings: only a part solved below gets new ones.
  for (let i = 0; i < working.length; i++) {
    const t = working[i].type ?? '';
    if (
      (ANALOG_TYPES.has(t) || t === 'hardware' || t === ELEMENT || t === 'output') &&
      hasAnyReading(working[i])
    ) {
      const target = mutableAt(i);
      for (const key of READINGS) delete target.data[key];
    }
  }

  /** Flag a part that has no answer, or the element it is inside of. */
  const flag = (id: string, warning: string): void => {
    const node = mutableById(opened.ownerOf.get(id) ?? id);
    if (node) Object.assign(node.data, { simWarning: warning, notSimulated: true });
  };
  /** Outputs behind such a part have no answer either. The warning on the part says why. */
  const flagOutputs = (parts: DigiNode[]): void => {
    for (const { id, type } of parts) {
      if (type !== 'output') continue;
      const idx = indexById.get(id);
      if (idx !== undefined && working[idx].data.value === 'X') {
        mutableAt(idx).data.notSimulated = true;
      }
    }
  };

  const isAnalog = ({ type }: DigiNode): boolean => ANALOG_TYPES.has(type ?? '');
  const isUnmodelled = ({ type }: DigiNode): boolean => PARTS_WITHOUT_MODEL.has(type ?? '');
  const isBoard = ({ type }: DigiNode): boolean => type === 'hardware';

  if (circuit.nodes.some((node) => isAnalog(node) || isUnmodelled(node) || isBoard(node))) {
    const voltages = new Map<string, Record<string, number>>();
    for (const island of partitionIslands(circuit.nodes, circuit.edges)) {
      const unmodelled = island.nodes.find(isUnmodelled);
      if (unmodelled) {
        const reason = `Not simulated: this circuit has ${PARTS_WITHOUT_MODEL.get(unmodelled.type ?? '')}, which DigiSim cannot simulate yet`;
        for (const node of island.nodes) if (isAnalog(node) || isUnmodelled(node)) flag(node.id, reason);
        flagOutputs(island.nodes);
      } else if (island.kind === 'analog') {
        solveAnalogIsland(island.nodes, island.edges, timeSeconds).forEach((outputs, nodeId) => {
          if (outputs.unsolved) return flag(nodeId, `Not simulated: ${outputs.unsolved}`);
          if (outputs.voltages) voltages.set(nodeId, outputs.voltages);
          const node = mutableById(nodeId);
          if (!node) {
            const owner = mutableById(opened.ownerOf.get(nodeId) ?? '');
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
          if (isAnalog(node) && !SWITCH_DIGITAL_TYPES.has(node.type ?? '')) flag(node.id, MIXED_ISLAND_WARNING);
        }
        flagOutputs(island.nodes);
      }
    }
    setPinVoltages(opened, voltages, mutableById);
  }

  // Structural sharing: reuse original node objects when nothing visible changed.
  let anyChanged = false;
  for (let i = 0; i < working.length; i++) {
    if (working[i] === nodes[i]) continue;
    if (sameSimulatedData(nodes[i].data, working[i].data)) {
      working[i] = nodes[i];
    } else {
      anyChanged = true;
    }
  }

  return { nodes: anyChanged ? working : nodes, unsettled: unsettledOut.value };
}

/**
 * Give elements the solved voltage on each of their pins, for the probe.
 * @param opened - The circuit with its elements opened up
 * @param voltages - Solved voltages per part and terminal
 * @param mutableById - Lookup returning a safely mutable canvas node by id
 */
function setPinVoltages(
  opened: OpenedCircuit,
  voltages: Map<string, Record<string, number>>,
  mutableById: (id: string) => DigiNode | undefined
): void {
  if (opened.ownerOf.size === 0 || voltages.size === 0) return;
  for (const { pins, junctions } of findNets(opened.nodes, opened.edges)) {
    const volts = pins.map(({ nodeId, handle }) => voltages.get(nodeId)?.[terminalOf(handle)]).find((v) => v !== undefined);
    if (volts === undefined) continue;
    for (const id of junctions) {
      const owner = opened.ownerOf.get(id);
      const element = owner === undefined ? undefined : mutableById(owner);
      if (element) element.data.voltages = { ...element.data.voltages, [id.slice(innerId(owner!, '').length)]: volts };
    }
  }
}
