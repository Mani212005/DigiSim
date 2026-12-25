/**
 * @file liveState.ts
 * @description Tells what the simulation writes into a circuit from what the user made. Only the
 * second is stored, so that solving a circuit does not count as changing it.
 */

import type { DigiNode, NodeData } from '../../types';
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
