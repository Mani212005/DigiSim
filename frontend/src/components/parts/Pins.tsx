/**
 * @file Pins.tsx
 * @description The points of a part where wires start and end. The point itself is tiny, so that a
 * wire ends exactly on the line of its part; the circle around it is only drawn.
 */

import React from 'react';
import { Handle, Position } from 'reactflow';
import type { ArtPin, Side } from '../../ui/parts/circuitArt';
import type { Level } from '../canvas/levels';

const POSITIONS: Record<Side, Position> = {
  left: Position.Left,
  right: Position.Right,
  top: Position.Top,
  bottom: Position.Bottom,
};

/**
 * All pins of a part.
 * @param props - The pins, and what a wired one carries
 * @returns A handle per pin and direction
 */
export function Pins({ pins, levelOf }: { pins: ArtPin[]; levelOf: (terminal: string) => Level | undefined }): React.ReactElement {
  return (
    <>
      {pins.map(({ terminal, at: [left, top], side, way }) => {
        const shared = { position: POSITIONS[side], style: { left, top }, className: `pin pin--${terminal || 'only'}${levelOf(terminal) ? ' pin--wired' : ''}` };
        return (
          <React.Fragment key={terminal}>
            {way !== 'out' && <Handle type="target" id={way ? terminal || undefined : `t:${terminal}`} {...shared} />}
            {way !== 'in' && <Handle type="source" id={way ? terminal || undefined : `s:${terminal}`} {...shared} />}
          </React.Fragment>
        );
      })}
    </>
  );
}
