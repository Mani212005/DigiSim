/**
 * @file SwitchHint.tsx
 * @description Tells someone who opened the first example what to press. It leaves as soon as a switch
 * was pressed.
 */

import React, { useEffect, useRef } from 'react';
import { useStore } from 'reactflow';
import type { DigiNode } from '../../types';

/** From the top of the switch to the hint, over the name. */
const OVER_NAME = 20;
/** Half of the hint and a gap: nearer to the edge of the canvas it would be cut. */
const HALF = 70;

const levels = (nodes: DigiNode[]): string => nodes.filter(({ type }) => type === 'input').map(({ id, data }) => `${id}${data.value}`).join();

/** The hint over the first switch of the circuit. */
export function SwitchHint({ nodes, onDone }: { nodes: DigiNode[]; onDone: () => void }): React.ReactElement | null {
  const [x, y, zoom] = useStore(({ transform }) => transform);
  const now = levels(nodes);
  const first = useRef(now);
  useEffect(() => {
    if (now !== first.current) onDone();
  }, [now, onDone]);

  const input = nodes.find(({ type }) => type === 'input');
  if (!input?.width) return null;
  const middle = x + (input.position.x + input.width / 2) * zoom;
  const left = Math.max(HALF, middle);
  return (
    <p className="switch-hint" role="status" style={{ left, top: y + (input.position.y - OVER_NAME) * zoom, '--to-switch': `${middle - left}px` } as React.CSSProperties}>
      Click the switch
    </p>
  );
}
