/**
 * @file IoNode.tsx
 * @description Where a signal enters and leaves the circuit: an Input is a switch between 0 and 1, an
 * Output is a lamp that also says its level in figures.
 */

import React from 'react';
import type { NodeProps } from 'reactflow';
import type { DigiNode, NodeData } from '../../types';
import { readPin } from '../../logic/simulation/readings';
import type { ArtPin } from '../../ui/parts/circuitArt';
import { useCanvas } from '../canvas/CanvasContext';
import { pinKey } from '../canvas/levels';
import { Pins } from './Pins';
import './parts.css';

type IoNodeProps = Pick<NodeProps<NodeData>, 'id' | 'data'>;

export const INPUT_SIZE = [72, 71] as const;
export const OUTPUT_SIZE = [62, 75] as const;
export const INPUT_PINS: ArtPin[] = [{ terminal: '', at: [72, 35.5], side: 'right', way: 'out' }];
export const OUTPUT_PINS: ArtPin[] = [{ terminal: '', at: [0, 37.5], side: 'left', way: 'in' }];

/** Name above the pill. */
const Name = ({ children }: { children: string }): React.ReactElement => (
  <div className="part__words part__words--name">
    <span className="part__name">{children}</span>
  </div>
);

/** A switch that puts a 0 or a 1 on its wire. */
export function InputNode({ id, data }: IoNodeProps): React.ReactElement {
  const { levels, updateNodeData } = useCanvas();
  const isHigh = data.value === 1;
  return (
    <div className={`part part--io io io--${isHigh ? 'high' : 'low'}`} style={{ width: INPUT_SIZE[0], height: INPUT_SIZE[1] }}>
      <svg className="part__art" width={INPUT_SIZE[0]} height={INPUT_SIZE[1]} aria-hidden="true">
        <rect className="io__pill" x={1} y={17.5} width={70} height={36} rx={18} />
        <path className="io__line" d="M54 35.5H73" />
        <circle className="io__contact io__contact--high" cx={37.5} cy={28} r={2.8} />
        <circle className="io__contact io__contact--low" cx={37.5} cy={43} r={2.8} />
        <path className="io__arm" d="M54 35.5H37" />
        <circle className="io__pivot" cx={54} cy={35.5} r={2.6} />
        <text className="io__figure" x={17.5} y={40}>{isHigh ? '1' : '0'}</text>
      </svg>
      <button type="button" className="io__press" role="switch" aria-checked={isHigh} aria-label={`${data.label} toggle`} onClick={() => updateNodeData(id, { value: isHigh ? 0 : 1 })} />
      <Pins pins={INPUT_PINS} levelOf={(terminal) => levels.pins.get(pinKey(id, terminal))} />
      <Name>{data.label}</Name>
    </div>
  );
}

/** Eight short lines around the lamp, without the one where the wire comes in. */
const RAYS = Array.from({ length: 7 }, (_, nth) => <path key={nth} d="M10.5 0H13" transform={`rotate(${nth * 45 - 135})`} />);

/** A lamp for a wire, with its level or its voltage. */
export function OutputNode({ id, data }: IoNodeProps): React.ReactElement {
  const { levels } = useCanvas();
  const level = levels.pins.get(pinKey(id, ''));
  const reading = readPin({ id, type: 'output', data } as DigiNode);
  // Without a wire there is nothing to say.
  const figure = !level ? '' : reading.kind === 'level' ? `${reading.level}` : reading.kind === 'voltage' ? `${Number(reading.volts.toFixed(1))} V` : '?';
  return (
    <div className={`part part--io io io--${level ?? 'open'}`} style={{ width: OUTPUT_SIZE[0], height: OUTPUT_SIZE[1] }} role="group" aria-label={figure ? `${data.label}: ${figure}` : data.label}>
      <svg className="part__art" width={OUTPUT_SIZE[0]} height={OUTPUT_SIZE[1]} aria-hidden="true">
        <rect className="io__pill" x={1} y={19.5} width={60} height={36} rx={18} />
        <path className="io__line" d="M-1 37.5H12" />
        <circle className="io__lamp" cx={20} cy={37.5} r={7} />
        <g className="io__rays" transform="translate(20 37.5)">{RAYS}</g>
        <text className={`io__figure${figure.length > 1 ? ' io__figure--long' : ''}`} x={figure.length > 1 ? 44 : 46} y={figure.length > 1 ? 41 : 42}>{figure}</text>
      </svg>
      <Pins pins={OUTPUT_PINS} levelOf={() => level} />
      <Name>{data.label}</Name>
    </div>
  );
}
