/**
 * @file JunctionNode.tsx
 * @description The dot where wires join. Pull a wire out of it to add a branch; select it first
 * to move it instead.
 */

import React from 'react';
import { Handle, Position, useStore } from 'reactflow';
import { useCanvas } from '../components/canvas/CanvasContext';
import { pinKey } from '../components/canvas/levels';

/** Fewer wires than this do not meet, they only turn a corner, so no dot is drawn. */
const JOINED = 3;

/**
 * Junction between wires.
 * @param props - Node id
 * @returns The dot with one connection point in its middle
 */
function JunctionNode({ id }: { id: string }): React.ReactElement {
  const isJoined = useStore(({ edges }) => edges.filter(({ source, target }) => source === id || target === id).length >= JOINED);
  const level = useCanvas().levels.pins.get(pinKey(id, 'dot')) ?? 'open';
  return (
    <div className={`junction junction--${level}${isJoined ? ' junction--joined' : ''}`}>
      <Handle type="target" id="t:dot" position={Position.Right} className="junction__pin" />
      <Handle type="source" id="s:dot" position={Position.Right} className="junction__pin" />
    </div>
  );
}

export default JunctionNode;
