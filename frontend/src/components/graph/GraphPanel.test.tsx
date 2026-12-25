/**
 * @file GraphPanel.test.tsx
 * @description The graph says what to do while it is empty, and shows a line with its reading for everything that is recorded.
 */

import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useGraph } from '../../hooks/useGraph';
import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { GraphPanel } from './GraphPanel';

const part = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({ id, type, position: { x: 0, y: 0 }, data: { label: id, value: 0, ...data } });

function Graph({ nodes, edges = [] }: { nodes: DigiNode[]; edges?: DigiEdge[] }): React.ReactElement {
  const graph = useGraph({ nodes, edges, isRunning: true, circuitKey: 'main' });
  const { record } = graph.history;
  React.useEffect(() => record(nodes, edges), [record, nodes, edges]);
  return <GraphPanel graph={graph} isRunning onToggleRun={jest.fn()} nodes={nodes} hasWires={edges.length > 0} selected={nodes.find(({ selected }) => selected)} />;
}

test('without wires it says to wire some parts', () => {
  render(<Graph nodes={[part('V1', 'vsource')]} />);
  expect(screen.getByText(/Wire some parts/)).toBeInTheDocument();
});

test('one click shows every voltage of a circuit without Inputs, and each line can go again', () => {
  const nodes = [part('V1', 'vsource', { param: 5, current: 0.005, voltages: { pos: 5, neg: 0 } }), part('R1', 'resistor', { param: 1000, voltages: { a: 5, b: 0 } }), part('G', 'ground')];
  const edges: DigiEdge[] = [
    { id: 'up', source: 'V1', sourceHandle: 's:pos', target: 'R1', targetHandle: 't:a' },
    { id: 'down', source: 'R1', sourceHandle: 's:b', target: 'G', targetHandle: 't:gnd' },
  ];
  render(<Graph nodes={nodes} edges={edges} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show all voltages' }));
  const [volts, current] = screen.getAllByRole('listitem');
  expect(within(volts).getByText('V1 +')).toBeInTheDocument();
  expect(within(volts).getByRole('status')).toHaveTextContent('5 V');
  expect(within(current).getByRole('status')).toHaveTextContent('5 mA');

  act(() => screen.getByRole('button', { name: 'Remove V1 + from the graph' }).click());
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
});

test('an Input has a line at once, and no button to remove it', () => {
  render(<Graph nodes={[part('A', 'input', { value: 1 })]} />);
  expect(within(screen.getByRole('listitem')).getByRole('status')).toHaveTextContent('1');
  expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
});
