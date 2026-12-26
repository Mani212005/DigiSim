/**
 * @file Notice.test.tsx
 * @description A problem stays until it is dismissed; work under way cannot be dismissed.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Notice } from './Notice';

test('a problem is an alert with a way to put it away', () => {
  const onDismiss = jest.fn();
  render(<Notice onDismiss={onDismiss}>Could not save</Notice>);
  expect(screen.getByRole('alert')).toHaveTextContent('Could not save');
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(onDismiss).toHaveBeenCalled();
});

test('work under way only says so', () => {
  render(<Notice>Opening your project</Notice>);
  expect(screen.getByRole('status')).toHaveTextContent('Opening your project');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
