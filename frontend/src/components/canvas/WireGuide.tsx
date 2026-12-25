/**
 * @file WireGuide.tsx
 * @description Shows the wire being drawn, with a dot where it would join another wire.
 */

import React from 'react';
import { useViewport } from 'reactflow';
import { routeWire } from '../../logic/wiring/routeWire';
import type { WireGuide as Guide } from '../../hooks/useWiring';
import './wiring.css';

/**
 * The wire being drawn, on top of the canvas.
 * @param props - Its route and what it would join
 * @returns The overlay, or null while no wire is drawn
 */
export function WireGuide({ guide }: { guide: Guide | null }): React.ReactElement | null {
  const { x, y, zoom } = useViewport();
  if (!guide) return null;
  return (
    <svg className="wire-guide" data-testid="wire-guide" aria-hidden="true">
      <g transform={`translate(${x} ${y}) scale(${zoom})`}>
        <path className="wire-guide__path" d={routeWire(guide.from, guide.to)} />
        {guide.edgeId && <circle className="wire-guide__dot" data-testid="wire-guide-dot" cx={guide.to.x} cy={guide.to.y} r={5} />}
      </g>
    </svg>
  );
}
