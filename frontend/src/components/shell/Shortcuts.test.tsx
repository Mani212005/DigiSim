/**
 * @file Shortcuts.test.tsx
 * @description The list names every key that works, and the window keeps the keys to itself.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { TOOL_KEYS } from '../../hooks/useCanvasTools';
import { Shortcuts } from './Shortcuts';

test('lists the keys', () => {
  render(<Shortcuts onClose={jest.fn()} />);
  // eslint-disable-next-line testing-library/no-node-access
  const keys = Array.from(document.querySelectorAll('kbd')).map(({ textContent }) => textContent);
  expect(keys).toEqual(expect.arrayContaining([...Object.keys(TOOL_KEYS).map((key) => key.toUpperCase()), 'Space', 'G', 'T', 'P', '0', 'Delete', 'Esc', '?']));
  expect(screen.getByText('Run or pause')).toBeInTheDocument();
});

test('the page behind it hears no keys, whatever has the focus', () => {
  const onPageKey = jest.fn();
  window.addEventListener('keydown', onPageKey);
  const onClose = jest.fn();
  render(<Shortcuts onClose={onClose} />);
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Delete' });
  fireEvent.keyDown(document.body, { key: 'Delete' });
  expect(onPageKey).not.toHaveBeenCalled();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  window.removeEventListener('keydown', onPageKey);
});

test('Tab goes round inside the window, and closing it gives the focus back', () => {
  const button = document.body.appendChild(document.createElement('button'));
  button.focus();
  const { unmount } = render(<Shortcuts onClose={jest.fn()} />);
  const close = screen.getByRole('button', { name: 'Close' });
  close.focus();
  fireEvent.keyDown(close, { key: 'Tab' });
  expect(close).toHaveFocus();
  unmount();
  expect(button).toHaveFocus();
  button.remove();
});
