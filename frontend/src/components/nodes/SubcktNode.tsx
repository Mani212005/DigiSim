/**
 * @file SubcktNode.tsx
 * @description A ready-made cell on the canvas: a box with its pins. Its sizes and the way inside
 * show while it is selected; a double-click also opens it.
 */

import React from 'react';
import { Handle, Position } from 'reactflow';
import type { NodeProps } from 'reactflow';
import { CellRegistry } from '../../logic/hierarchy/CellRegistry';
import type { NodeData, PortDirection, PortSide } from '../../types';
import type { CellPort } from '../../types/hierarchy';
import { useCanvas } from '../canvas/CanvasContext';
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
 * @param props - Node id, data and whether it is selected
 * @returns The box, with its sizes while selected
 */
export function SubcktNode({ id, data, selected }: Pick<NodeProps<NodeData>, 'id' | 'data' | 'selected'>): React.ReactElement {
  const { updateNodeData } = useCanvas();
  const cellName = data.cellName || 'INVERTER';
  const cell = CellRegistry.getCell(cellName);
  const ports = cell?.ports ?? PLAIN_PORTS;
  const params: Record<string, number | string> = data.params ?? { ...cell?.parameters };

  const setParam = (key: string, typed: string): void => {
    const size = Number(typed);
    updateNodeData(id, { params: { ...params, [key]: Number.isNaN(size) ? typed : size } });
  };
  const open = (event: React.MouseEvent): void => {
    event.stopPropagation();
    window.dispatchEvent(new CustomEvent('digisim:drilldown', { detail: { cellName, params, nodeId: id } }));
  };

  return (
    <div className="cell" role="group" aria-label={data.label || cellName} onDoubleClick={open}>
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
      {selected && (
        <div className="cell__more nodrag">
          {Object.entries(params).map(([key, size]) => (
            <label key={key} className="part__field">
              {key}
              <input value={String(size)} aria-label={`${key} of ${data.label}`} onChange={(event) => setParam(key, event.target.value)} />
            </label>
          ))}
          <button type="button" className="cell__open" aria-label={`Open ${data.label || cellName}`} onClick={open}>
            Look inside
          </button>
        </div>
      )}
    </div>
  );
}

export default SubcktNode;
