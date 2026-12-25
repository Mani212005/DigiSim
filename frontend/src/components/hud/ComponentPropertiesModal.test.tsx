/**
 * @file ComponentPropertiesModal.test.tsx
 * @description Checks that a transistor's operating point comes from the solver or is reported as missing.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import ComponentPropertiesModal from './ComponentPropertiesModal';
import type { NodeData } from '../../types';

/** Open the properties of an NMOS. */
const show = (data: Partial<NodeData>): void => {
  render(
    <ComponentPropertiesModal
      open
      node={{ id: 'm1', type: 'nmos', position: { x: 0, y: 0 }, data: { label: 'M1', ...data } }}
      onClose={jest.fn()}
      onUpdateNodeData={jest.fn()}
    />
  );
};

test('shows the solved operating point', () => {
  show({ region: 'Triode', current: 0.0005, vth: 0.47 });
  expect(screen.getByText('TRIODE')).toBeInTheDocument();
  expect(screen.getByText('0.5000 mA')).toBeInTheDocument();
  expect(screen.getByText('0.470 V')).toBeInTheDocument();
});

test('says that there is no operating point before the solver has one', () => {
  show({});
  expect(screen.getByText(/not solved/i)).toBeInTheDocument();
  expect(screen.queryByText(/mA$/)).not.toBeInTheDocument();
  expect(screen.queryByText('CUTOFF')).not.toBeInTheDocument();
});
