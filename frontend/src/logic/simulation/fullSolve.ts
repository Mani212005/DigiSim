/**
 * @file fullSolve.ts
 * @description Solves a whole circuit. All levels come first, from the digital solver. Then the
 * canvas is split into circuits that are not connected, with the user's elements opened up into their
 * parts, and the analog solver finds the voltages in those with analog parts. Where gates meet
 * analog parts, the levels of the gates drive the analog side.
 */

import type { AnalogOutputs, CustomComponentDefinition, DigiEdge, DigiNode, NodeData } from '../../types';
import { definitionOf, innerId, openElements } from '../library/elements';
import type { OpenedCircuit } from '../library/elements';
import { perLibrary } from '../library/personalLibrary';
import { highVolts } from '../wiring/highVolts';
import { electricalCircuit, findNets } from '../wiring/nets';
import { terminalOf } from '../wiring/pins';
import { unifySupplies } from '../wiring/supplies';
import { solveAnalogIsland, undrivenGates, undrivenReason } from './analogSolve';
import { isClock, START } from './clocks';
import { runCircuit } from './digital';
import { ANALOG_TYPES, needsVoltages, partitionIslands, supplyOf } from './islands';
import { READINGS } from './liveState';
import { solveMixedIsland } from './mixed';

/** Parts that can be drawn but that no solver has a model for. */
const PARTS_WITHOUT_MODEL: ReadonlyMap<string, string> = new Map([
  ['capacitor', 'a capacitor'],
  ['inductor', 'an inductor'],
  ['bjtNpn', 'an NPN transistor'],
  ['bjtPnp', 'a PNP transistor'],
]);

/** Parts that have levels even when the analog side of their circuit has no answer. */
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

const hasReadings = ({ data }: DigiNode): boolean => READINGS.some((key) => data[key] !== undefined);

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

/** Whether an element has a gate or a clock in it, which only the digital solver knows. */
const hasGates: (element: CustomComponentDefinition) => boolean = perLibrary(
  ({ subcircuit }) =>
    subcircuit.nodes.some((node) => {
      const inner = definitionOf(node);
      return inner ? hasGates(inner) : isClock(node) || (node.type?.endsWith('Gate') ?? false);
    }),
  false
);

/**
 * Open up the elements for the analog solver, down to the last transistor. Those with gates in them
 * that the digital solver ran as a unit stay closed, and drive their wires as a gate does.
 * @param circuit - The circuit as the digital solver opened it, with its levels
 * @returns The circuit, with one voltage per supply name; the canvas's own symbols decide
 */
function openForVoltages({ nodes, edges, ownerOf }: OpenedCircuit): OpenedCircuit {
  const further = openElements({ nodes, edges }, (element) => !hasGates(element));
  const owners = new Map(ownerOf);
  further.ownerOf.forEach((owner, id) => owners.set(id, ownerOf.get(owner) ?? owner));
  return { nodes: owners.size > 0 ? unifySupplies(further.nodes) : further.nodes, edges: further.edges, ownerOf: owners };
}

/**
 * Simulate the whole canvas: first all levels, then the voltages of every circuit with analog parts.
 * @param nodes - Canvas parts, which are never written to
 * @param edges - Canvas wires
 * @param time - How long the simulation has run; drives clocks and blinking pins
 * @returns The parts with their results. A part that stays the same is the same object, and so is the list
 */
export function simulate(nodes: DigiNode[], edges: DigiEdge[], time = START): DigiNode[] {
  const levels = runCircuit(nodes, edges, time);
  const opened = openForVoltages(levels.opened);
  const circuit = electricalCircuit(opened.nodes, opened.edges);

  // Only a part solved below gets new readings.
  const working = levels.nodes.map(withoutReadings);
  const indexById = new Map(working.map(({ id }, index) => [id, index]));

  const voltages = new Map<string, Record<string, number>>();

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

  /** Show what the analog solver found for a part, or for the element it is inside of. */
  const show = (outputs: AnalogOutputs, id: string): void => {
    if (outputs.voltages) voltages.set(id, outputs.voltages);
    const warning = outputs.undecided ? `Not simulated: ${outputs.undecided}` : outputs.simWarning;
    const node = mutableById(id);
    if (!node) {
      const owner = mutableById(opened.ownerOf.get(id) ?? '');
      // An element can hold several circuits. That one of them has no answer matters most.
      if (owner && warning && !owner.data.notSimulated) owner.data.simWarning = warning;
      return;
    }
    node.data.voltages = outputs.voltages;
    if (node.type === 'output') return;
    node.data.current = outputs.current;
    node.data.voltageDrop = outputs.voltageDrop;
    if (outputs.brightness !== undefined) node.data.brightness = outputs.brightness;
    if (warning) node.data.simWarning = warning;
    if (outputs.region) node.data.region = outputs.region;
    if (outputs.vth !== undefined) node.data.vth = outputs.vth;
    if (outputs.cdf) node.data.cdf = outputs.cdf;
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
  const isDigital = (node: DigiNode): boolean => !isAnalog(node) && !isBoard(node) && node.type !== 'output';

  if (circuit.nodes.some((node) => isAnalog(node) || isUnmodelled(node) || isBoard(node))) {
    const high = highVolts(circuit.nodes);
    for (const island of partitionIslands(circuit.nodes, circuit.edges)) {
      const unmodelled = island.nodes.find(isUnmodelled);
      if (unmodelled) {
        const reason = `Not simulated: this circuit has ${PARTS_WITHOUT_MODEL.get(unmodelled.type ?? '')}, which DigiSim cannot simulate yet`;
        for (const node of island.nodes) if (isAnalog(node) || isUnmodelled(node)) flag(node.id, reason);
        flagOutputs(island.nodes);
      } else if (island.kind === 'analog') {
        solveAnalogIsland(island.nodes, island.edges, time.seconds).forEach((outputs, id) => {
          if (outputs.unsolved) flag(id, `Not simulated: ${outputs.unsolved}`);
          else show(outputs, id);
        });
      } else if (needsVoltages(island.nodes, supplyOf(island.nodes, high)) && island.nodes.some(isDigital)) {
        const { solved, failed, warnings } = solveMixedIsland(island, {
          high,
          seconds: time.seconds,
          levelInto: levels.levelInto,
        });
        const typeOf = new Map(island.nodes.map(({ id, type = '' }) => [id, type]));
        solved.forEach(show);
        failed.forEach((reason, id) => {
          if (!SWITCH_DIGITAL_TYPES.has(typeOf.get(id)!)) flag(id, reason);
        });
        warnings.forEach((warning, id) => {
          const node = mutableById(opened.ownerOf.get(id) ?? id);
          if (node) node.data.simWarning = warning;
        });
        flagOutputs(island.nodes.filter(({ id }) => !solved.has(id)));
      } else if (island.mixed) {
        flagOutputs(island.nodes);
        // Solved in levels. The transistor solver leaves a wire behind such a gate floating, but says nothing.
        for (const transistor of undrivenGates(island.nodes, island.edges)) {
          const node = mutableById(transistor.id);
          if (node) node.data.simWarning = `Not simulated: ${undrivenReason(transistor)}`;
        }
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
