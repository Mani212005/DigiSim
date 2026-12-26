/**
 * @file ZoomControls.tsx
 * @description Zoom out, the zoom now (click to fit everything), and zoom in.
 */

import React from 'react';
import { useReactFlow, useViewport } from 'reactflow';
import { Icon } from '../../ui/Icon';
import './ZoomControls.css';

/**
 * Zoom buttons in the corner of the canvas.
 * @param props - How to fit the whole circuit
 * @returns Three buttons in a row
 */
export function ZoomControls({ onFit }: { onFit: () => void }): React.ReactElement {
  const { zoomIn, zoomOut } = useReactFlow();
  const { zoom } = useViewport();
  return (
    <div className="zoom-controls">
      <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomOut({ duration: 120 })}>
        <Icon name="minus" />
      </button>
      <button type="button" aria-label="Fit to screen" title="Fit to screen" onClick={onFit}>
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomIn({ duration: 120 })}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
