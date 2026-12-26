/**
 * @file BoardView.test.tsx
 * @description The board is drawn whole: every part, name and track within the picture.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { SAMPLE_CIRCUITS } from '../examples/sampleCircuits';
import { BoardView } from './BoardView';
import { drawBoard, FIRST_LOOK } from './drawBoard';
import type { BoardLayer } from './drawBoard';

/** A canvas that remembers the points it was given. */
function paper(): { ctx: CanvasRenderingContext2D; points: [number, number][]; names: string[] } {
  const points: [number, number][] = [];
  const names: string[] = [];
  const point = (x: number, y: number): void => void points.push([x, y]);
  const nothing = (): void => undefined;
  const ctx = {
    moveTo: point, lineTo: point, ellipse: point, fillText: (text: string, x: number, y: number) => { names.push(text); point(x, y); },
    clearRect: nothing, beginPath: nothing, closePath: nothing, fill: nothing, stroke: nothing,
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, points, names };
}

const ALL: ReadonlySet<BoardLayer> = new Set<BoardLayer>(['board', 'tracks', 'parts', 'names']);

test.each(SAMPLE_CIRCUITS.map((circuit) => [circuit.title, circuit] as const))('%s fits on a wide and on a narrow screen', (_, circuit) => {
  for (const [width, height] of [[850, 480], [340, 400]]) {
    const { ctx, points, names } = paper();
    drawBoard(ctx, { width, height, font: 'sans-serif' }, circuit, FIRST_LOOK, ALL);
    expect(names).toHaveLength(circuit.nodes.length);
    expect(points.filter(([x, y]) => !(x >= 0 && x <= width && y >= 0 && y <= height))).toEqual([]);
  }
});

test('an empty canvas has words instead of a board', () => {
  render(<BoardView nodes={[]} edges={[]} onClose={jest.fn()} />);
  expect(screen.getByText('There is nothing on the canvas yet.')).toBeInTheDocument();
});

test('a layer can be hidden and shown', () => {
  render(<BoardView nodes={SAMPLE_CIRCUITS[0].nodes} edges={SAMPLE_CIRCUITS[0].edges} onClose={jest.fn()} />);
  const names = screen.getByRole('checkbox', { name: 'Names' });
  fireEvent.click(names);
  expect(names).not.toBeChecked();
  fireEvent.click(names);
  expect(names).toBeChecked();
});
