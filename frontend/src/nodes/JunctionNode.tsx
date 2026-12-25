/**
 * @file JunctionNode.tsx
 * @description The dot where wires join. Pull a wire out of it to add a branch; select it first
 * to move it instead.
 */

import React from 'react';
import { Handle, Position, useStore } from 'reactflow';
import type { NodeData } from '../types';

/** Fewer wires than this do not meet, they only turn a corner, so no dot is drawn. */
const JOINED = 3;

/**
 * Junction between wires.
 * @param props - Node id and the level of its wire
 * @returns The dot with one connection point in its middle
 */
function JunctionNode({ id, data }: { id: string; data: NodeData }): React.ReactElement {
  const isJoined = useStore(({ edges }) => edges.filter(({ source, target }) => source === id || target === id).length >= JOINED);
  return (
    <div className={`junction${isJoined ? ' junction--joined' : ''}${data.value === 1 ? ' junction--on' : ''}`}>
      <Handle type="target" id="t:dot" position={Position.Right} className="junction__pin" />
      <Handle type="source" id="s:dot" position={Position.Right} className="junction__pin" />
    </div>
  );
}

export default JunctionNode;
