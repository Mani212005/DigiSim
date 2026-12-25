/**
 * @file drawings.test.tsx
 * @description Every icon, symbol and real part draws, and the values printed on a part are right.
 */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render, screen } from '@testing-library/react';
import { Icon, ICON_NAMES } from '../Icon';
import { PartSymbol } from './PartSymbol';
import { REAL_PART_TYPES, RealPart, capacitorCode, resistorBands } from './RealPart';
import { PART_GROUPS } from '../../components/shell/parts';

/** No longer offered, but old circuits hold them. */
const GATES = ['andGate', 'nandGate', 'norGate', 'notGate', 'orGate', 'xnorGate', 'xorGate'];
const PART_TYPES = [...PART_GROUPS.flatMap(({ parts }) => parts.map(({ type }) => type)), ...GATES, 'port'];
const DRAWN_AS_CHIPS = [...GATES, 'subckt'].sort();

test('every icon has its own drawing', () => {
  const drawings = ICON_NAMES.map((name) => renderToStaticMarkup(<Icon name={name} />));
  expect(new Set(drawings).size).toBe(ICON_NAMES.length);
});

test('every part the app knows has its own symbol', () => {
  const drawings = PART_TYPES.map((type) => renderToStaticMarkup(<PartSymbol type={type} />));
  expect(new Set(drawings).size).toBe(PART_TYPES.length);
});

test('every part the app knows has its own real drawing', () => {
  const drawings = PART_TYPES.map((type) => renderToStaticMarkup(<RealPart type={type} />));
  expect(new Set(drawings).size).toBe(PART_TYPES.length);
  expect(PART_TYPES.filter((type) => !REAL_PART_TYPES.includes(type)).sort()).toEqual(DRAWN_AS_CHIPS);
});

test('an icon is announced only when it is given a label', () => {
  render(<><Icon name="trash" /><Icon name="close" label="Close" /></>);
  expect(screen.getAllByRole('img')).toHaveLength(1);
  expect(screen.getByRole('img', { name: 'Close' })).toBeInTheDocument();
});

test('symbol lines keep their width at any size', () => {
  expect(renderToStaticMarkup(<PartSymbol type="pmos" size={24} />)).toContain('stroke-width="3"');
  expect(renderToStaticMarkup(<PartSymbol type="pmos" size={48} />)).toContain('stroke-width="1.5"');
});

test('an unknown part is drawn as a plain block', () => {
  expect(renderToStaticMarkup(<PartSymbol type="toString" />)).toBe(renderToStaticMarkup(<PartSymbol type="subckt" />));
});

test('the bands of a resistor spell its value', () => {
  const [black, brown, red, orange, yellow, , , violet] = ['#3b3f46', '#8a5a3c', '#d2392e', '#ee7d22', '#f0c419', '', '', '#8a55c4'];
  const gold = '#cfae4e';
  expect(resistorBands(220)).toEqual([red, red, brown]);
  expect(resistorBands(10_000)).toEqual([brown, black, orange]);
  expect(resistorBands(47)).toEqual([yellow, violet, black]);
  expect(resistorBands(4.7)).toEqual([yellow, violet, gold]);
  // Rounds up to the next power of ten without losing a digit.
  expect(resistorBands(999)).toEqual([brown, black, red]);
});

test('a capacitor carries the code printed on real ones', () => {
  expect(capacitorCode(100_000)).toBe('104');
  expect(capacitorCode(10)).toBe('100');
  expect(capacitorCode(4.7)).toBe('4.7');
});
