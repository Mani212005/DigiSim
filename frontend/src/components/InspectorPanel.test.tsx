/**
 * @file InspectorPanel.test.tsx
 * @description Checks that the inspector shows solved readings only and says so when there are none.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import InspectorPanel from './InspectorPanel';
import type { NodeData } from '../types';

/** Show the inspector for one part. */
const show = (type: string, data: Partial<NodeData>): void => {
  render(
    <InspectorPanel
      node={{ id: 'p1', type, position: { x: 0, y: 0 }, data: { label: 'P1', ...data } }}
      updateNodeData={jest.fn()}
      onDelete={jest.fn()}
    />
  );
};

test('shows the solved voltage across an analog part', () => {
  show('resistor', { param: 1000, voltageDrop: 2.5 });
  expect(screen.getByText('2.50 V')).toBeInTheDocument();
});

test('shows a logic level as a level, not as an invented voltage', () => {
  show('andGate', { value: 1 });
  expect(screen.getByText('HIGH (1)')).toBeInTheDocument();
  expect(screen.queryByText(/5\.00/)).not.toBeInTheDocument();
});

test('says when there is no reading', () => {
  show('capacitor', { param: 10 });
  expect(screen.getByText('Not simulated')).toBeInTheDocument();
  expect(screen.queryByText(/2\.48/)).not.toBeInTheDocument();
});

test('names no board pin that was never assigned and offers no pretend ADC', () => {
  show('resistor', { param: 1000 });
  expect(screen.queryByText(/GPIO/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /adc/i })).not.toBeInTheDocument();
});
