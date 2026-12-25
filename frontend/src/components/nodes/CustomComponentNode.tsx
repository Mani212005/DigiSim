/**
 * @file CustomComponentNode.tsx
 * @description One of the user's own elements on the canvas. Double-click looks inside.
 */

import React, { useEffect } from 'react';
import { Handle, Position, useUpdateNodeInternals } from 'reactflow';
import type { NodeProps } from 'reactflow';
import { openElement } from '../../hooks/useCellNavigation';
import { useLibraryElements } from '../../hooks/useLibraryElements';
import { pinPosition } from '../../logic/library/elementSymbol';
import { findElement } from '../../logic/library/personalLibrary';
import type { ElementPin, NodeData } from '../../types';
import ElementSymbol from '../ElementSymbol';

const POSITION: Record<ElementPin['side'], Position> = {
  LEFT: Position.Left,
  RIGHT: Position.Right,
  TOP: Position.Top,
  BOTTOM: Position.Bottom,
};

/**
 * A placed element with a connection point for each pin.
 * @param props - Node id and data
 * @returns The element as the library has it now
 */
export default function CustomComponentNode({ id, data }: NodeProps<NodeData>): React.ReactElement {
  useLibraryElements();
  const element = findElement(data.subcircuitRef);

  // ReactFlow measures the connection points once, so it has to hear when they move.
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => updateNodeInternals(id), [id, element, updateNodeInternals]);

  if (!element) {
    return <div className="element-missing">{data.label}: this browser does not have this element.</div>;
  }
  return (
    <div
      title={data.simWarning ?? 'Double-click to look inside'}
      onDoubleClick={(event) => {
        event.stopPropagation();
        openElement(element.id);
      }}
    >
      <ElementSymbol element={element}>
        {element.pins.map((pin) => {
          const { x, y } = pinPosition(element, pin);
          const isUpright = pin.side === 'LEFT' || pin.side === 'RIGHT';
          const handle = {
            position: POSITION[pin.side],
            className: 'element-symbol__handle',
            style: isUpright ? { top: y } : { left: x },
          };
          return (
            <React.Fragment key={pin.id}>
              {pin.type !== 'OUTPUT' && <Handle type="target" id={`t:${pin.id}`} {...handle} />}
              {pin.type !== 'INPUT' && <Handle type="source" id={`s:${pin.id}`} {...handle} />}
            </React.Fragment>
          );
        })}
      </ElementSymbol>
    </div>
  );
}
