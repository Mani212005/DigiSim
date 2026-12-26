/**
 * @file readings.test.ts
 * @description Tests for reading pins without rounding, solving for chosen inputs, and the history
 * of signals.
 */

import type { DigiEdge, DigiNode, NodeData, ProjectState, Reading } from '../../types';
import { saveElements } from '../library/personalLibrary';
import { simulate } from './index';
import { pinsOnWire, readPin, readWire, solveFor } from './readings';
import { createSignalHistory } from './signalHistory';

const part = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, value: 0, ...data },
});
/** A wire between "part/terminal" ends. */
const wire = (from: string, to: string): DigiEdge => {
  const [source, sourceHandle] = from.split('/');
  const [target, targetHandle] = to.split('/');
  const isGate = target.startsWith('g');
  return {
    id: `${from}>${to}`,
    source,
    sourceHandle: sourceHandle ? `s:${sourceHandle}` : null,
    target,
    targetHandle: targetHandle ? (isGate ? targetHandle : `t:${targetHandle}`) : null,
  };
};
const high: Reading = { kind: 'level', level: 1 };
const low: Reading = { kind: 'level', level: 0 };
const unknown = (why: 'floating' | 'undefined' | 'notSimulated'): Reading => ({ kind: 'unknown', why });

const FET = { techNode: '180nm' as const, width: 1.2, length: 0.18 };
const inverter: ProjectState = {
  nodes: [part('in', 'input'), part('vdd', 'vdd', { param: 5 }), part('p', 'pmos', FET), part('n', 'nmos', FET), part('gnd', 'ground'), part('Y', 'output')],
  edges: [wire('in', 'p/g'), wire('in', 'n/g'), wire('vdd/vdd', 'p/s'), wire('p/d', 'n/d'), wire('p/d', 'Y'), wire('n/s', 'gnd/gnd')],
};
const divider: ProjectState = {
  nodes: [part('vdd', 'vdd', { param: 1.8 }), part('r1', 'resistor', { param: 1000 }), part('r2', 'resistor', { param: 1000 }), part('gnd', 'ground'), part('Y', 'output')],
  edges: [wire('vdd/vdd', 'r1/a'), wire('r1/b', 'r2/a'), wire('r2/b', 'gnd/gnd'), wire('r1/b', 'Y')],
};
/** Two NOR gates; Y remembers which input was high last. */
const latch: ProjectState = {
  nodes: [part('S', 'input'), part('R', 'input'), part('g1', 'norGate'), part('g2', 'norGate'), part('Y', 'output')],
  edges: [wire('R', 'g1/a'), wire('g2', 'g1/b'), wire('S', 'g2/a'), wire('g1', 'g2/b'), wire('g1', 'Y')],
};
const solve = (circuit: ProjectState, inputs: Record<string, 0 | 1> = {}): Reading | undefined =>
  solveFor(circuit, new Map(Object.entries(inputs))).get('Y');

beforeEach(() => localStorage.clear());

describe('solving for chosen inputs', () => {
  test('gives plain levels, and changes nothing in the circuit', () => {
    const before = JSON.stringify(inverter);
    expect([solve(inverter, { in: 0 }), solve(inverter, { in: 1 })]).toEqual([high, low]);
    expect(JSON.stringify(inverter)).toBe(before);
  });

  test('gives a voltage in between as a voltage', () => {
    expect(solve(divider)).toEqual({ kind: 'voltage', volts: expect.closeTo(0.9) });
  });

  test('says when nothing drives an output', () => {
    expect(solve({ nodes: [part('Y', 'output')], edges: [] })).toEqual(unknown('floating'));
    const loose = { nodes: [...divider.nodes, part('r3', 'resistor', { param: 1 })], edges: [...divider.edges.slice(0, 3), wire('r3/a', 'Y')] };
    expect(solve(loose)).toEqual(unknown('floating'));
  });

  test('says when two outputs fight', () => {
    const nodes = [part('A', 'input'), part('B', 'input'), part('Y', 'output')];
    expect(solve({ nodes, edges: [wire('A', 'Y'), wire('B', 'Y')] }, { A: 0, B: 1 })).toEqual(unknown('undefined'));
  });

  test('says when it cannot simulate the parts in between', () => {
    const cap = [part('A', 'input', { value: 1 }), part('c', 'capacitor'), part('Y', 'output')];
    expect(solve({ nodes: cap, edges: [wire('A', 'c/a'), wire('c/b', 'Y')] })).toEqual(unknown('notSimulated'));
  });

  test.each([0, 1] as const)('does not take what a latch holds now (%s) for the answer', (held) => {
    const now = { ...latch, nodes: latch.nodes.map((node) => (node.id === 'g1' ? { ...node, data: { ...node.data, value: held } } : node)) };
    expect(solve(now, { S: 1, R: 0 })).toEqual(high);
    expect(solve(now, { S: 0, R: 1 })).toEqual(low);
    expect(solve(now, { S: 0, R: 0 })).toEqual(unknown('undefined'));
  });

  test('the same for a latch inside an element', () => {
    const now = '2026-01-01T00:00:00.000Z';
    saveElements([
      {
        id: 'sr', name: 'SR', category: 'My Library', subcircuit: latch, createdAt: now, updatedAt: now,
        pins: [
          { id: 'S', label: 'S', type: 'INPUT', side: 'LEFT' },
          { id: 'R', label: 'R', type: 'INPUT', side: 'LEFT' },
          { id: 'Y', label: 'Y', type: 'OUTPUT', side: 'RIGHT' },
        ],
      },
    ]);
    const circuit: ProjectState = {
      nodes: [part('S', 'input'), part('R', 'input'), part('e', 'customComponent', { value: {}, subcircuitRef: 'sr' }), part('Y', 'output')],
      edges: [wire('S', 'e/S'), wire('R', 'e/R'), wire('e/Y', 'Y')],
    };
    expect(solve(circuit, { S: 1, R: 0 })).toEqual(high);
    expect(solve(circuit, { S: 0, R: 0 })).toEqual(unknown('undefined'));
  });

  test('follows a chain that is longer than one run of the solver', () => {
    const count = 120;
    const gates = Array.from({ length: count }, (_, i) => part(`g${i}`, 'notGate')).reverse();
    const wires = gates.map((_, i) => wire(i ? `g${i - 1}` : 'A', `g${i}/a`));
    const chain = { nodes: [part('A', 'input'), ...gates, part('Y', 'output')], edges: [...wires, wire(`g${count - 1}`, 'Y')] };
    expect([solve(chain, { A: 0 }), solve(chain, { A: 1 })]).toEqual([low, high]);
  });
});

test('an output among analog parts settles, so the canvas is not drawn over and over', () => {
  const once = simulate(divider.nodes, divider.edges);
  expect(simulate(once, divider.edges)).toEqual(once);
  expect(readPin(once.find(({ id }) => id === 'r1')!, 's:a')).toEqual({ kind: 'voltage', volts: expect.closeTo(1.8) });
});

describe('reading a wire', () => {
  /** Read the wire on a part after solving. */
  const read = (nodes: DigiNode[], edges: DigiEdge[], nodeId: string, handle: string | null = null): Reading => {
    const solved = simulate(nodes, edges);
    return readWire(solved, edges, pinsOnWire(solved, edges, { nodeId, handle }));
  };

  test('the input of a gate does not stand for its wire, wherever the wire was started', () => {
    const nodes = [part('A', 'input', { value: 1 }), part('B', 'input'), part('g', 'andGate'), part('dot', 'junction')];
    const fromTheDot = [wire('dot', 'g/a'), wire('A', 'dot'), wire('B', 'g/b')];
    const fromTheGate = [{ ...wire('g', 'A'), sourceHandle: 'a', targetHandle: null }, wire('B', 'g/b')];
    expect([read(nodes, fromTheDot, 'dot'), read(nodes, fromTheGate, 'A'), read(nodes, fromTheGate, 'g', 'a')]).toEqual([high, high, high]);
  });

  test('says when nothing drives it, though it ends on a gate', () => {
    expect(read([part('g', 'notGate'), part('dot', 'junction')], [wire('dot', 'g/a')], 'g', 'a')).toEqual(unknown('floating'));
  });

  test('says when two parts drive it to different levels', () => {
    const inputs = [part('A', 'input', { value: 1 }), part('B', 'input')];
    expect(read([...inputs, part('g', 'notGate')], [wire('A', 'g/a'), wire('B', 'g/a')], 'A')).toEqual(unknown('undefined'));
    // The Input is at 1, and the transistor that is on pulls the same wire to ground.
    const pulled = [part('A', 'input', { value: 1 }), part('n', 'nmos', FET), part('gnd', 'ground')];
    expect(read(pulled, [wire('A', 'n/g'), wire('A', 'n/d'), wire('n/s', 'gnd/gnd')], 'A')).toEqual(unknown('undefined'));
  });
});

describe('signal history', () => {
  let now = 0;
  const start = (maxSamples?: number): ReturnType<typeof createSignalHistory> => {
    now = 1000;
    return createSignalHistory(maxSamples, () => now);
  };
  const at = (value: 0 | 1): DigiNode[] => simulate(inverter.nodes.map((node) => (node.id === 'in' ? { ...node, data: { ...node.data, value } } : node)), inverter.edges);

  test('keeps the changes of each input and output with their time', () => {
    const history = start();
    history.record(at(0), inverter.edges);
    now += 500;
    history.record(at(0), inverter.edges);
    now += 500;
    history.record(at(1), inverter.edges);
    expect(history.signals()).toEqual([
      { id: 'in', label: 'in', type: 'input', samples: [{ time: 0, reading: low }, { time: 1, reading: high }] },
      { id: 'Y', label: 'Y', type: 'output', samples: [{ time: 0, reading: high }, { time: 1, reading: low }] },
    ]);
  });

  test('stands still while paused', () => {
    const history = start();
    history.record(at(0), inverter.edges);
    now += 1000;
    history.setRunning(false);
    now += 60000;
    history.record(at(1), inverter.edges);
    expect(history.elapsed()).toBe(1);
    expect(history.signals()[0].samples).toHaveLength(1);
    history.setRunning(true);
    now += 1000;
    history.record(at(1), inverter.edges);
    expect(history.signals()[0].samples[1].time).toBe(2);
  });

  test('keeps only the newest samples, and tells nobody when nothing changed', () => {
    const history = start(3);
    const onChange = jest.fn();
    history.subscribe(onChange);
    for (let i = 0; i < 6; i++) {
      now += 1000;
      history.record(at((i % 2) as 0 | 1), inverter.edges);
    }
    expect(history.signals()[0].samples.map(({ time }) => time)).toEqual([4, 5, 6]);
    const signals = history.signals();
    history.record(at(1), inverter.edges);
    expect(history.signals()).toBe(signals);
    expect(onChange).toHaveBeenCalledTimes(6);
  });

  test('forgets a deleted signal, and everything for another circuit', () => {
    const history = start();
    history.record(at(0), inverter.edges);
    history.record(at(0).filter(({ id }) => id !== 'Y'), inverter.edges);
    expect(history.signals().map(({ id }) => id)).toEqual(['in']);
    now += 1000;
    history.clear();
    expect([history.signals(), history.elapsed()]).toEqual([[], 0]);
  });
});
