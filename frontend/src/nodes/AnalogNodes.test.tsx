/**
 * @file AnalogNodes.test.tsx
 * @description Tests for the readouts the analog parts show on the canvas.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { ReactFlowProvider } from 'reactflow';
import { ResistorNode } from './AnalogNodes';

test.each([
  [0.0136, '13.6 mA'],
  [0.0000172, '17.2 µA'],
  [-0.0000172, '-17.2 µA'],
  [0, '0.0 mA'],
  [1e-12, '0.0 mA'],
])('a current of %d A reads %s', (current, text) => {
  render(
    <ReactFlowProvider>
      <ResistorNode id="r1" data={{ label: 'R1', param: 10000, current }} updateNodeData={jest.fn()} />
    </ReactFlowProvider>
  );
  expect(screen.getByText(text)).toBeInTheDocument();
});
