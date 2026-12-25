/**
 * @file incremental.ts
 * @description Solves a circuit again and again, as the canvas does, and computes only the parts that
 * a change can reach. A circuit of gates, clocks and elements made of them is solved this way. Any
 * other one is solved whole, but not at all when nothing in it changed, as while dragging a part.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode } from '../../types';
import { ELEMENT } from '../library/elements';
import { getElementLookup, libraryVersion, perLibrary } from '../library/personalLibrary';
import { START, timersIn } from './clocks';
import type { SimulationTime } from './clocks';
import { settle, wiringOf } from './digital';
import type { SimulateCircuit, Wiring } from './digital';
import { simulate, withoutReadings } from './fullSolve';

const LOGIC_TYPES: ReadonlySet<string> = new Set(['input', 'output', 'junction', 'clock', 'clockSource']);

/** Whether every part is a gate or the like, or an element made of only those. */
function isPlainLogic(nodes: DigiNode[]): boolean {
  const lookup = getElementLookup();
  return nodes.every(({ type = '', data }) => {
    if (type !== ELEMENT) return LOGIC_TYPES.has(type) || type.endsWith('Gate');
    const element = lookup(data.subcircuitRef);
    return element !== undefined && isPlainElement(element);
  });
}

const isPlainElement: (element: CustomComponentDefinition) => boolean = perLibrary(
  ({ subcircuit }) => isPlainLogic(subcircuit.nodes),
  false
);

/** What a session remembers of its last solve. */
interface LastSolve {
  /** The parts with their results. */
  nodes: DigiNode[];
  edges: DigiEdge[];
  library: number;
  time: SimulationTime;
  /** Indices of the parts that this solve changed. What listens to them is computed again. */
  changed: number[];
  /** Indices of the parts that never settle. They are computed again whenever anything is. */
  restless: number[];
  /** Of a circuit that is plain logic. */
  wiring?: Wiring;
}

/** Whether a circuit has the same parts and wires as the one solved last, whatever is written on them. */
const isSameCircuit = (last: LastSolve, nodes: DigiNode[], edges: DigiEdge[]): boolean =>
  last.edges === edges &&
  last.library === libraryVersion() &&
  last.nodes.length === nodes.length &&
  nodes.every(({ id, type, data }, index) => {
    const before = last.nodes[index];
    return id === before.id && type === before.type && data.subcircuitRef === before.data.subcircuitRef;
  });

const hasTimer = (node: DigiNode): boolean => {
  const { clocks, pins } = timersIn([node]);
  return clocks.length + pins.length > 0;
};

/**
 * Start a session. Every canvas needs its own.
 * @returns A function that gives the same results as simulate(), as long as it is called with the
 *   results of its last call, changed or not
 */
export function createSimulationSession(): SimulateCircuit {
  let last: LastSolve | null = null;

  return (nodes, edges, time = START) => {
    const before = last && isSameCircuit(last, nodes, edges) ? last : undefined;
    let due: number[] | undefined;
    if (before) {
      const isLater = time.micros !== before.time.micros || time.seconds !== before.time.seconds;
      const isTouched = (node: DigiNode, index: number): boolean =>
        node.data !== before.nodes[index].data || (isLater && hasTimer(node));
      const touched = nodes.flatMap((node, index) => (isTouched(node, index) ? [index] : []));
      if (touched.length + before.changed.length === 0) {
        last = { ...before, nodes, time };
        return nodes;
      }
      due = [...touched, ...before.changed, ...before.restless];
    }

    const wiring = before ? before.wiring : isPlainLogic(nodes) ? wiringOf(nodes, edges) : undefined;
    let result: DigiNode[];
    let restless: number[] = [];
    if (wiring) {
      const clean = nodes.some((node) => withoutReadings(node) !== node) ? nodes.map(withoutReadings) : nodes;
      ({ nodes: result, restless } = settle(clean, wiring, time, [], due));
    } else {
      result = simulate(nodes, edges, time);
    }
    const changed = result.flatMap((node, index) => (node === nodes[index] ? [] : [index]));
    last = { nodes: result, edges, library: libraryVersion(), time, changed, restless, wiring };
    return result;
  };
}
