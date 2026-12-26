/**
 * @file HoverReading.test.tsx
 * @description Resting on a wire or a pin says what it carries, without inventing volts or amperes.
 */

import React, { useRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { simulate } from '../../logic/simulation';
import type { DigiEdge, DigiNode, NodeData } from '../../types';
import { HoverReading } from './HoverReading';

const part = (id: string, type: string, data: Partial<NodeData> = {}): DigiNode => ({ id, type, position: { x: 0, y: 0 }, data: { label: id, value: 0, ...data } });

function Canvas({ nodes, edges, isOff = false }: { nodes: DigiNode[]; edges: DigiEdge[]; isOff?: boolean }): React.ReactElement {
  const canvas = useRef<HTMLDivElement>(null);
  return (
    <div ref={canvas}>
      <svg><g className="react-flow__edge" data-testid="rf__edge-w"><path data-testid="wire" /></g></svg>
      <div className="react-flow__handle" data-testid="pin" data-nodeid="R1" data-handleid="t:a" />
      <p>Empty</p>
      <HoverReading nodes={nodes} edges={edges} canvas={canvas} isOff={isOff} />
    </div>
  );
}
const rest = (element: HTMLElement): void => {
  fireEvent(element, new MouseEvent('pointermove', { bubbles: true, clientX: 10, clientY: 10 }));
  act(() => void jest.advanceTimersByTime(200));
};
const loop = [part('V1', 'vsource', { param: 5 }), part('R1', 'resistor', { param: 1000 })];
const wires: DigiEdge[] = [
  { id: 'w', source: 'V1', sourceHandle: 's:pos', target: 'R1', targetHandle: 't:a' },
  { id: 'back', source: 'R1', sourceHandle: 's:b', target: 'V1', targetHandle: 't:neg' },
];

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('a wire says its voltage and its current, a pin its voltage', () => {
  render(<Canvas nodes={simulate(loop, wires)} edges={wires} />);
  rest(screen.getByTestId('wire'));
  expect(screen.getByRole('tooltip')).toHaveTextContent('5 V5 mA');
  rest(screen.getByTestId('pin'));
  expect(screen.getByRole('tooltip')).toHaveTextContent(/^5 V$/);
  rest(screen.getByText('Empty'));
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});

test('between logic parts it says the level and nothing else', () => {
  const edges: DigiEdge[] = [{ id: 'w', source: 'A', target: 'Y' }];
  render(<Canvas nodes={simulate([part('A', 'input', { value: 1 }), part('Y', 'output')], edges)} edges={edges} />);
  rest(screen.getByTestId('wire'));
  expect(screen.getByRole('tooltip')).toHaveTextContent(/^1$/);
});

test('stays away while a wire is drawn', () => {
  render(<Canvas nodes={simulate(loop, wires)} edges={wires} isOff />);
  rest(screen.getByTestId('wire'));
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});
