/**
 * @file NetlistPanel.test.tsx
 * @description The JSON that is shown can be put back on a canvas.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { parseNetlist } from '../logic/netlistIO';
import type { DigiNode } from '../types';
import NetlistPanel from './NetlistPanel';

const part = (id: string, type: string): DigiNode => ({ id, type, position: { x: 40, y: 80 }, data: { label: id, value: 0 } });
const wire = { id: 'w', source: 'A', target: 'Y' };

test('what JSON shows is what Import reads', () => {
  const onToggle = jest.fn();
  render(<NetlistPanel nodes={[part('A', 'input'), part('Y', 'output')]} edges={[wire]} open onToggle={onToggle} onExport={jest.fn()} onImportOpen={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
  const shown = JSON.parse(screen.getByText(/"components"|"nodes"|"nets"/).textContent!);
  expect(parseNetlist(shown)).toMatchObject({ ok: true });
  fireEvent.click(screen.getByRole('button', { name: 'Hide netlist' }));
  expect(onToggle).toHaveBeenCalled();
});
