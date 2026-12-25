/**
 * @file mixed.ts
 * @description Circuits in which gates meet analog parts. The digital solver went first, so the level
 * on every gate, Input and clock is known. Here each of them becomes a small voltage source on its
 * wire, and what hangs on it is solved as an analog circuit. The other way round does not work yet: a
 * gate does not read a voltage. Where that matters, or where the voltage on a wire does not fit the
 * level that was used for it, the part says so.
 */

import type { AnalogOutputs, DigiEdge, DigiNode } from '../../types';
import { ELEMENT } from '../library/elements';
import { findNets } from '../wiring/nets';
import { pinRole, terminalOf } from '../wiring/pins';
import type { Pin } from '../wiring/pins';
import { isClock } from './clocks';
import { levelAt } from './digital';
import type { Level } from './digital';
import { ANALOG_TYPES, NEEDS_VOLTAGES, partitionIslands } from './islands';
import type { SimulationIsland } from './islands';
import { DRIVER, solveAnalogIsland } from './mna';

/** Parts of the supply voltage from which a gate takes a voltage for a 1, and up to which for a 0. */
const CLEAR_1 = 0.7;
const CLEAR_0 = 0.3;

const NO_VOLTAGE_INPUT = 'Not simulated: an analog part drives its input, and gates cannot read a voltage yet';

export interface MixedOptions {
  /** Volts of a logic 1. */
  high: number;
  seconds: number;
  /** The level that the digital solver used on an input. */
  levelInto: (pin: Pin) => Level;
}

export interface MixedResult {
  /** Voltages and currents of the parts that were solved. */
  solved: Map<string, AnalogOutputs>;
  /** Why a part was not simulated. */
  failed: Map<string, string>;
  /** What to know about a part that was simulated. */
  warnings: Map<string, string>;
}

/** A wire with analog parts on it, by what its pins do. */
interface MixedNet {
  analog: Pin[];
  drivers: Pin[];
  outputs: Pin[];
  listeners: Pin[];
}

const isAnalogPart = ({ type = '' }: DigiNode): boolean => ANALOG_TYPES.has(type) || type === 'hardware';
const isClear = (level: Level | undefined): boolean => level === 0 || level === 1;

/**
 * Solve the analog parts of an island that also has gates, Inputs or clocks.
 * @param island - Parts and wires, with the levels from the digital solver on the parts
 * @param options - What the digital side is like
 * @returns What was found, by part
 */
export function solveMixedIsland(island: SimulationIsland, { high, seconds, levelInto }: MixedOptions): MixedResult {
  const byId = new Map(island.nodes.map((node) => [node.id, node]));
  const nodeOf = ({ nodeId }: Pin): DigiNode => byId.get(nodeId)!;
  const driverId = ({ nodeId, handle }: Pin): string => `${nodeId}/${terminalOf(handle)}`;

  const nets = findNets(island.nodes, island.edges).map(({ pins }): MixedNet => {
    const digital = pins.filter((pin) => !isAnalogPart(nodeOf(pin)));
    const isDriver = (pin: Pin): boolean => isClock(nodeOf(pin)) || pinRole(nodeOf(pin), pin) === 'out';
    return {
      analog: pins.filter((pin) => isAnalogPart(nodeOf(pin))),
      drivers: digital.filter(isDriver),
      outputs: digital.filter((pin) => nodeOf(pin).type === 'output'),
      listeners: digital.filter((pin) => !isDriver(pin) && nodeOf(pin).type !== 'output'),
    };
  }).filter(({ analog }) => analog.length > 0);

  // The analog side alone. What drives it from the digital side is a source on the wire.
  const parts = new Map(island.nodes.filter(isAnalogPart).map((node) => [node.id, node]));
  const levels = new Map<string, Level>();
  /** The part behind each of those sources. */
  const sourceOf = new Map<string, string>();
  const wires: DigiEdge[] = [];
  for (const { analog: [hub, ...others], drivers, outputs } of nets) {
    const join = (nodeId: string, handle: string | null): void => {
      wires.push({ id: `mixed:${wires.length}`, source: hub.nodeId, sourceHandle: hub.handle, target: nodeId, targetHandle: handle });
    };
    for (const { nodeId, handle } of others) join(nodeId, handle);
    for (const pin of outputs) {
      parts.set(pin.nodeId, nodeOf(pin));
      join(pin.nodeId, null);
    }
    for (const pin of drivers) {
      const level = levelAt(nodeOf(pin), pin.handle);
      if (level === 'Z') continue;
      const id = driverId(pin);
      levels.set(id, level);
      sourceOf.set(id, pin.nodeId);
      parts.set(id, { id, type: DRIVER, position: { x: 0, y: 0 }, data: { label: nodeOf(pin).data.label, param: level === 1 ? high : 0 } });
      join(id, null);
    }
  }

  const solved: MixedResult['solved'] = new Map();
  const failed: MixedResult['failed'] = new Map();
  const warnings: MixedResult['warnings'] = new Map();
  /** Parts next to a resistor or the like. Transistors alone get levels, from the switch-level solver. */
  const measured = new Set<string>();
  for (const circuit of partitionIslands(Array.from(parts.values()), wires)) {
    if (!circuit.nodes.some(({ type }) => NEEDS_VOLTAGES.has(type ?? ''))) continue;
    for (const { id } of circuit.nodes) measured.add(id);
    const unclear = circuit.nodes.find(({ id }) => levels.has(id) && !isClear(levels.get(id)));
    const outputs = unclear ? undefined : solveAnalogIsland(circuit.nodes, circuit.edges, seconds);
    for (const { id, type } of circuit.nodes) {
      const result = outputs?.get(id);
      if (type === DRIVER) {
        // A part with one output shows what it drives. It keeps its level, so it gets no voltages.
        const driver = byId.get(sourceOf.get(id)!)!;
        if (driver.type !== ELEMENT && result && !result.unsolved) solved.set(driver.id, { ...result, voltages: undefined });
        continue;
      }
      const reason = unclear ? `${unclear.data.label} gives no clear 0 or 1` : result!.unsolved;
      if (!reason) solved.set(id, result!);
      else if (type !== 'output') failed.set(id, `Not simulated: ${reason}`);
    }
  }

  for (const { analog: [hub], drivers, outputs, listeners } of nets) {
    if (!measured.has(hub.nodeId)) continue;
    const terminals = solved.get(hub.nodeId)?.voltages;
    const volts = terminals && Object.entries(terminals).find(([name]) => name === terminalOf(hub.handle))?.[1];
    /** Whether the wire is really at this level. */
    const fits = (level: Level): boolean =>
      volts !== undefined && ((level === 1 && volts >= CLEAR_1 * high) || (level === 0 && volts <= CLEAR_0 * high));
    // An Output on the wire of a gate shows a level, like any other, as long as that is the truth.
    for (const { nodeId } of outputs) {
      if (drivers.length > 0 && fits(nodeOf({ nodeId, handle: null, type: 'target' }).data.value as Level)) solved.delete(nodeId);
    }
    for (const pin of listeners) {
      const used = levelInto(pin);
      if (fits(used)) continue;
      const { value } = nodeOf(pin).data;
      const results = typeof value === 'object' ? Object.values(value) : [value];
      if (!isClear(used)) {
        // A gate can be sure of its output all the same: an AND with a 0 on the other input.
        if (!results.every(isClear)) failed.set(pin.nodeId, NO_VOLTAGE_INPUT);
      } else if (volts !== undefined) {
        const name = terminalOf(pin.handle).toUpperCase();
        warnings.set(
          pin.nodeId,
          `Input ${name && `${name} `}is at ${volts.toFixed(2)} V, which is not a clear ${used}. It was simulated as a ${used}`
        );
      }
    }
  }
  return { solved, failed, warnings };
}
