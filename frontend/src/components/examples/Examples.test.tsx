/**
 * @file Examples.test.tsx
 * @description The examples can be seen, opened and closed.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Examples } from './Examples';
import { SAMPLE_CIRCUITS } from './sampleCircuits';

const onClose = jest.fn();
const onOpen = jest.fn();

beforeEach(() => jest.clearAllMocks());

const open = (): void => {
  render(<Examples onClose={onClose} onOpen={onOpen} />);
};

test('every example has its name, a sentence and a picture with all its wires', () => {
  open();
  for (const { title, description, edges } of SAMPLE_CIRCUITS) {
    const card = screen.getByRole('button', { name: new RegExp(`^${title}`) });
    expect(card).toHaveTextContent(description);
    // eslint-disable-next-line testing-library/no-node-access
    expect(card.querySelectorAll('.circuit-drawing__wire')).toHaveLength(edges.length);
  }
});

test('a click opens the example', () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: /^2-bit adder/i }));
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(onOpen.mock.calls[0][0].id).toBe('4bit-ripple-adder');
});

test('the button, Escape and a click beside the window close it, and a click in it does not', () => {
  open();
  fireEvent.mouseDown(screen.getByRole('heading', { name: 'Examples' }));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  // eslint-disable-next-line testing-library/no-node-access
  fireEvent.mouseDown(screen.getByRole('dialog').parentElement!);
  expect(onClose).toHaveBeenCalledTimes(3);
});
