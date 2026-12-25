/**
 * @file liveState.ts
 * @description Tells what the simulation writes into a circuit from what the user made. Only the
 * second is stored, so that neither solving a circuit nor a running clock counts as changing it.
 */

import type { DigiNode, NodeData, ProjectState } from '../../types';
import { ELEMENT } from '../library/elements';

/** Readings that belong to one solve and are dropped before the next. */
export const READINGS = ['current', 'voltageDrop', 'voltages', 'brightness', 'region', 'vth', 'simWarning', 'notSimulated'] as const;
/** Everything the simulation writes. On an Input, the value is the user's. */
const WRITTEN: ReadonlySet<string> = new Set(['value', 'memory', 'a', 'b', 'inputA', 'inputB', 'cdf', ...READINGS]);

/**
 * Take out what the simulation wrote: gates and elements forget what they hold, Inputs stay as they are.
 * @param nodes - Parts
 * @returns The parts as if just placed
 */
export const withoutResults = (nodes: DigiNode[]): DigiNode[] =>
  nodes.map((node) => {
    const isInput = node.type === 'input';
    const made = Object.entries(node.data).filter(([key]) => !WRITTEN.has(key) || (isInput && key === 'value'));
    const data = Object.fromEntries(made) as unknown as NodeData;
    return { ...node, data: isInput ? data : { ...data, value: node.type === ELEMENT ? {} : 0 } };
  });

/** What using a circuit changes: levels, switches and sliders. */
const IN_USE = ['value', 'memory', 'closed', 'percent'] as const;

/**
 * Go back to an earlier circuit without going back in time: what is running keeps its state.
 * @param earlier - The circuit to show
 * @param now - The parts as they are now
 * @returns The earlier circuit, with the levels, switches and sliders of now
 */
export function keepRunning(earlier: ProjectState, now: DigiNode[]): ProjectState {
  const running = new Map(now.map((node) => [node.id, node]));
  const nodes = earlier.nodes.map((node) => {
    const same = running.get(node.id);
    if (!same || same.type !== node.type) return node;
    const data = { ...node.data };
    for (const key of IN_USE) {
      if (same.data[key] === undefined) delete data[key];
      else Object.assign(data, { [key]: same.data[key] });
    }
    return { ...node, data };
  });
  return { ...earlier, nodes };
}
