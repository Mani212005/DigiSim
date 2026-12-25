/**
 * @file SelectionToolbar.tsx
 * @description Floating toolbar above the current selection, with the actions for the selected
 * parts or wires. It follows the selection through pan and zoom (App passes the live viewport).
 */

import React from 'react';
import { getRectOfNodes } from 'reactflow';
import type { SelectionToolbarProps } from '../types';
import './SelectionToolbar.css';

/** Height of the toolbar plus a gap to the selection, in pixels. */
const HEIGHT = 48;

/**
 * Floating toolbar for the current selection.
 * @param props - Nodes to float above, live viewport, and the actions that apply
 * @returns Rendered toolbar, or null without a selection
 */
function SelectionToolbar({
  anchorNodes,
  viewport,
  onDelete,
  onDuplicate,
  onCombine,
  onOpen,
}: SelectionToolbarProps): React.ReactElement | null {
  if (anchorNodes.length < 1) return null;

  const rect = getRectOfNodes(anchorNodes);
  // Project flow coordinates into wrapper-relative screen space.
  const screenX = (rect.x + rect.width / 2) * viewport.zoom + viewport.x;
  const screenY = rect.y * viewport.zoom + viewport.y;

  return (
    <div
      className="selection-actions"
      role="toolbar"
      aria-label="Selection actions"
      style={{ '--x': `${screenX}px`, top: Math.max(8, screenY - HEIGHT) } as React.CSSProperties}
    >
      {onCombine && <button onClick={onCombine}>Combine</button>}
      {onOpen && <button onClick={onOpen}>Open</button>}
      {onDuplicate && <button onClick={onDuplicate}>Duplicate</button>}
      <button onClick={onDelete}>Delete</button>
    </div>
  );
}

export default SelectionToolbar;
