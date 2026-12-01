/**
 * @file PhotoToSchematicModal.test.tsx
 * @description Exercises visibility and controls of the browser detection dialog.
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import PhotoToSchematicModal from './PhotoToSchematicModal';

describe('PhotoToSchematicModal component tests', () => {
  test('renders modal header and tabs', () => {
    const handleClose = jest.fn();
    const handleApply = jest.fn();

    render(<PhotoToSchematicModal onClose={handleClose} onApplySchematic={handleApply} />);

    expect(screen.getByText(/"Snap-to-Simulate" YOLO Circuit Vision/i)).toBeInTheDocument();
    expect(screen.getByText(/Photo Upload & Drag\/Drop/i)).toBeInTheDocument();
    expect(screen.getByText(/Live Webcam Capture/i)).toBeInTheDocument();
  });

  test('calls onClose when cancel button is clicked', () => {
    const handleClose = jest.fn();
    const handleApply = jest.fn();

    render(<PhotoToSchematicModal onClose={handleClose} onApplySchematic={handleApply} />);

    const cancelBtn = screen.getByText('Cancel');
    fireEvent.click(cancelBtn);

    expect(handleClose).toHaveBeenCalledTimes(1);
  });
});
