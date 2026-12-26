/**
 * @file parts.test.tsx
 * @description Parts on the canvas: their words, what can be pressed, and when a transistor or a pin shows.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ReactFlowProvider } from 'reactflow';
import type { NodeData } from '../../types';
import { CIRCUIT_ART } from '../../ui/parts/circuitArt';
import { CanvasContext } from '../canvas/CanvasContext';
import { pinKey } from '../canvas/levels';
import type { Level } from '../canvas/levels';
import SubcktNode from '../nodes/SubcktNode';
import { InputNode, OutputNode } from './IoNode';
import { PartNode } from './PartNode';
import { amperes, ohms } from './partValues';

const updateNodeData = jest.fn();
beforeEach(() => updateNodeData.mockReset());

/** Draw one node with id "x" whose pins carry these levels. */
const show = (node: React.ReactElement, carried: Record<string, Level> = {}, isReal = false) =>
  render(
    <ReactFlowProvider>
      <CanvasContext.Provider value={{ levels: { wires: new Map(), pins: new Map(Object.entries(carried).map(([pin, level]) => [pinKey('x', pin), level])), logicWires: new Set() }, isReal, updateNodeData }}>
        {node}
      </CanvasContext.Provider>
    </ReactFlowProvider>
  );
const part = (type: string, data: Partial<NodeData> = {}, selected = false): React.ReactElement => (
  <PartNode id="x" type={type} data={{ label: 'X1', value: 0, ...data }} selected={selected} />
);

test.each([
  [220, '220 Ω'],
  [4700, '4.7 kΩ'],
  [2200000, '2.2 MΩ'],
])('%d ohm reads %s', (value, text) => expect(ohms(value)).toBe(text));

test.each([
  [0.0136, '13.6 mA'],
  [-0.0000172, '-17.2 µA'],
  [1e-12, undefined],
  [undefined, undefined],
])('a current of %p A reads %p', (value, text) => expect(amperes(value)).toBe(text));

test.each(Object.keys(CIRCUIT_ART))('%s is drawn as a symbol and as a real part, with a lead to every pin that has one', (type) => {
  const { pins, symbol, real } = CIRCUIT_ART[type];
  const names = pins.map(({ terminal }) => terminal);
  [symbol, real].forEach((drawing) => expect(names).toEqual(expect.arrayContaining(Object.keys(drawing?.leads ?? {}))));
  show(part(type));
  show(part(type), {}, true);
  expect(screen.getAllByText('X1')).toHaveLength(2);
});

test('a transistor says its size and how it works, and lights up only when it passes on a 1', () => {
  const { rerender } = show(part('nmos', { width: 1.2, length: 0.18, region: 'Saturation' }), { g: 'high', d: 'low', s: 'low' });
  expect(screen.getByText('1.2 / 0.18 µm')).toBeInTheDocument();
  expect(screen.getByText('Saturation')).toBeInTheDocument();
  expect(screen.getByRole('group')).toHaveClass('part--on');
  expect(screen.getByRole('group')).not.toHaveClass('part--live');
  rerender(<div />);
  show(part('pmos'), { g: 'low', d: 'high', s: 'high' });
  expect(screen.getByRole('group')).toHaveClass('part--live');
});

test('a value can be changed on the canvas while the part is selected', () => {
  show(part('resistor', { param: 220 }, true));
  fireEvent.change(screen.getByLabelText('Resistance for X1'), { target: { value: '330' } });
  expect(updateNodeData).toHaveBeenCalledWith('x', { param: 330 });
});

test('a press opens a closed switch', () => {
  show(part('analogSwitch', { closed: true }));
  fireEvent.click(screen.getByRole('switch', { name: 'X1 toggle' }));
  expect(updateNodeData).toHaveBeenCalledWith('x', { closed: false });
});

test('a press on an Input changes its level', () => {
  show(<InputNode id="x" data={{ label: 'A', value: 0 }} />);
  expect(screen.getByRole('switch', { name: 'A toggle' })).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(screen.getByRole('switch'));
  expect(updateNodeData).toHaveBeenCalledWith('x', { value: 1 });
});

test('an Output says its level, its voltage, that it is not known, or nothing without a wire', () => {
  const says = (data: Partial<NodeData>, level?: Level): string | null => {
    const { unmount } = show(<OutputNode id="x" data={{ label: 'Y', value: 0, ...data }} />, level && { '': level });
    const name = screen.getByRole('group').getAttribute('aria-label');
    unmount();
    return name;
  };
  expect(says({ value: 1 }, 'high')).toBe('Y: 1');
  expect(says({ voltages: { a: 3.32 } }, 'voltage')).toBe('Y: 3.3 V');
  expect(says({ value: 'X' as unknown as number }, 'conflict')).toBe('Y: ?');
  expect(says({})).toBe('Y');
});

test('a ready-made cell shows its sizes while selected, and opens', () => {
  const dispatch = jest.spyOn(window, 'dispatchEvent');
  show(<SubcktNode id="x" selected data={{ label: 'X1', value: 0, cellName: 'INVERTER', params: { W_p: 2.4 } }} />);
  expect(screen.getByText('INVERTER')).toBeInTheDocument();
  expect(screen.getByLabelText('W_p of X1')).toHaveValue('2.4');
  fireEvent.click(screen.getByRole('button', { name: 'Open X1' }));
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'digisim:drilldown', detail: { cellName: 'INVERTER', params: { W_p: 2.4 }, nodeId: 'x' } }));
  dispatch.mockRestore();
});
