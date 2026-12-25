/**
 * @file fullSolve.ts
 * @description Solves a whole circuit. All levels come first, from the digital solver. Then the
 * canvas is split into circuits that are not connected, with the user's elements opened up into their
 * parts, and the analog solver finds the voltages in those with analog parts. A circuit in which
 * gates meet analog parts gets levels only, and its analog parts say that they were not simulated.
 */

import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { ELEMENT, innerId, openAll } from '../library/elements';
import type { OpenedCircuit } from '../library/elements';
import { electricalCircuit, findNets } from '../wiring/nets';
import { terminalOf } from '../wiring/pins';
import { START } from './clocks';
import { runSimulation } from './digital';
import { ANALOG_TYPES, partitionIslands } from './islands';
import { READINGS } from './liveState';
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

/** Whether two results of the same part are the same, down to the marks on the symbol's inputs. */
const isSameResult = (a: NodeData, b: NodeData): boolean =>
  a === b ||
  (!readingsDiffer(a, b) &&
    a.inputA === b.inputA &&
    a.inputB === b.inputB &&
    a.a === b.a &&
    a.b === b.b &&
    JSON.stringify(a.cdf) === JSON.stringify(b.cdf));

const hasReadings = ({ type, data }: DigiNode): boolean =>
  (ANALOG_TYPES.has(type ?? '') || ['hardware', ELEMENT, 'output'].includes(type ?? '')) &&
  READINGS.some((key) => data[key] !== undefined);

/**
 * Drop the readings of an earlier solve.
 * @param node - A part
 * @returns The part without them; the same object when it has none
 */
export function withoutReadings(node: DigiNode): DigiNode {
  if (!hasReadings(node)) return node;
  const data = { ...node.data };
  for (const key of READINGS) delete data[key];
  return { ...node, data };
}

/**
 * Simulate the whole canvas: first all levels, then the voltages of every circuit with analog parts.
 * @param nodes - Canvas parts, which are never written to
 * @param edges - Canvas wires
 * @param time - How long the simulation has run; drives clocks and blinking pins
 * @returns The parts with their results. A part that stays the same is the same object, and so is the list
 */
export function simulate(nodes: DigiNode[], edges: DigiEdge[], time = START): DigiNode[] {
  const opened = openAll({ nodes, edges });
  const circuit = electricalCircuit(opened.nodes, opened.edges);

  // Only a part solved below gets new readings.
  const working = runSimulation(nodes, edges, time).map(withoutReadings);
  const indexById = new Map(working.map(({ id }, index) => [id, index]));

  /** A part to write on: a copy, made the first time. */
  const mutableAt = (i: number): DigiNode => {
    if (working[i] === nodes[i]) working[i] = { ...nodes[i], data: { ...nodes[i].data } };
    return working[i];
  };

  /** Return a safely mutable node by canvas id, if present. */
  const mutableById = (id: string): DigiNode | undefined => {
    const idx = indexById.get(id);
    return idx === undefined ? undefined : mutableAt(idx);
  };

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
        solveAnalogIsland(island.nodes, island.edges, time.seconds).forEach((outputs, nodeId) => {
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

  let isChanged = false;
  working.forEach(({ data }, i) => {
    if (isSameResult(nodes[i].data, data)) working[i] = nodes[i];
    else isChanged = true;
  });
  return isChanged ? working : nodes;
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
