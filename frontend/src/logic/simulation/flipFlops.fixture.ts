/**
 * @file flipFlops.fixture.ts
 * @description Circuits with flip-flops for tests: made of gates, as a user would draw them.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode, ProjectState } from '../../types';

export const part = (id: string, type: string, data: object = {}): DigiNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, value: 0, ...data },
});

/** A wire between two ends, each written as `part` or `part/handle`. */
export const wire = (from: string, to: string): DigiEdge => {
  const [source, sourceHandle = null] = from.split('/');
  const [target, targetHandle = null] = to.split('/');
  return { id: `${from}-${to}`, source, sourceHandle, target, targetHandle };
};

/**
 * A flip-flop that takes D when its clock rises: two latches of NAND gates, one after the other.
 * @param name - Goes in front of the ids. Its outputs are the gates `Q` and `QN`
 * @param d - What drives D
 * @param clock - What drives the clock
 */
export function flipFlop(name: string, d: string, clock: string): ProjectState {
  const own = (id: string): string => `${name}${id}`;
  const nodes: DigiNode[] = [];
  const edges: DigiEdge[] = [];
  const gate = (id: string, type: string, a: string, b?: string): void => {
    nodes.push(part(own(id), type));
    edges.push(wire(a, `${own(id)}/a`));
    if (b) edges.push(wire(b, `${own(id)}/b`));
  };
  const latch = (id: string, input: string, enable: string, q: string, qn: string): void => {
    gate(`${id}not`, 'notGate', input);
    gate(`${id}set`, 'nandGate', input, enable);
    gate(`${id}reset`, 'nandGate', own(`${id}not`), enable);
    gate(q, 'nandGate', own(`${id}set`), own(qn));
    gate(qn, 'nandGate', own(`${id}reset`), own(q));
  };
  gate('closed', 'notGate', clock);
  latch('first', d, own('closed'), 'M', 'MN');
  latch('second', own('M'), clock, 'Q', 'QN');
  return { nodes, edges };
}

/** Counts 0 to 3 on the gates `lowQ` and `highQ`: each flip-flop is the clock of the next. */
export function counter(clock: string): ProjectState {
  const low = flipFlop('low', 'lowQN', clock);
  const high = flipFlop('high', 'highQN', 'lowQN');
  return { nodes: [...low.nodes, ...high.nodes], edges: [...low.edges, ...high.edges] };
}

/** The flip-flop as an element with the pins D, CLK and Q. */
export function flipFlopElement(): CustomComponentDefinition {
  const { nodes, edges } = flipFlop('', 'D', 'CLK');
  return {
    id: 'flip-flop',
    name: 'Flip-flop',
    category: 'User Library',
    pins: [
      { id: 'D', label: 'D', type: 'INPUT', side: 'LEFT' },
      { id: 'CLK', label: 'CLK', type: 'INPUT', side: 'LEFT' },
      { id: 'OUT', label: 'Q', type: 'OUTPUT', side: 'RIGHT' },
    ],
    subcircuit: { nodes: [part('D', 'input'), part('CLK', 'input'), ...nodes, part('OUT', 'output')], edges: [...edges, wire('Q', 'OUT')] },
    createdAt: '',
    updatedAt: '',
  };
}
