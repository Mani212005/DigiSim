/**
 * @file SubcktNode.tsx
 * @description A ready-made cell on the canvas: a box with its pins. A double-click opens it.
 */

import React from 'react';
import { Handle, Position } from 'reactflow';
import type { NodeProps } from 'reactflow';
import { insideOf } from '../../hooks/useCellNavigation';
import { CellRegistry } from '../../logic/hierarchy/CellRegistry';
import type { NodeData, PortDirection, PortSide } from '../../types';
import type { CellPort } from '../../types/hierarchy';
import '../parts/parts.css';

const POSITIONS: Record<PortSide, Position> = {
  left: Position.Left,
  right: Position.Right,
  top: Position.Top,
  bottom: Position.Bottom,
};
const SIDES: Record<PortDirection, PortSide> = { in: 'left', out: 'right', inout: 'top' };
const PLAIN_PORTS: CellPort[] = [
  { name: 'in', direction: 'in', side: 'left' },
  { name: 'out', direction: 'out', side: 'right' },
];

const sideOf = ({ side, direction }: CellPort): PortSide => side ?? SIDES[direction];

/**
 * A ready-made cell.
 * @param props - Node id and data
 * @returns The box
 */
export function SubcktNode({ id, data }: Pick<NodeProps<NodeData>, 'id' | 'data'>): React.ReactElement {
  const cellName = data.cellName || 'INVERTER';
  const cell = CellRegistry.getCell(cellName);
  const ports = cell?.ports ?? PLAIN_PORTS;
  return (
    <div className="cell" role="group" aria-label={data.label || cellName} onDoubleClick={(event) => {
      event.stopPropagation();
      insideOf({ id, type: 'subckt', data })?.();
    }}>
      <span className="part__name">{data.label || cellName}</span>
      <span className="part__value">{cellName}</span>
      {ports.map((port) => {
        const side = sideOf(port);
        const beside = ports.filter((other) => sideOf(other) === side);
        const along = `${((beside.indexOf(port) + 1) / (beside.length + 1)) * 100}%`;
        const place = side === 'left' || side === 'right' ? { top: along } : { left: along };
        return (
          <React.Fragment key={port.name}>
            {port.direction !== 'out' && <Handle type="target" id={`t:${port.name}`} position={POSITIONS[side]} style={place} />}
            {port.direction !== 'in' && <Handle type="source" id={`s:${port.name}`} position={POSITIONS[side]} style={place} />}
            <span className={`cell__pin cell__pin--${side}`} style={place}>{port.name}</span>
          </React.Fragment>
        );
      })}
    </div>
  );
}

export default SubcktNode;
