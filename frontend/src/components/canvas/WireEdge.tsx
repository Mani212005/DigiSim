/**
 * @file WireEdge.tsx
 * @description Draws one wire. An end on a junction has no direction of its own, so the route
 * picks one.
 */

import React from 'react';
import { BaseEdge } from 'reactflow';
import type { EdgeProps } from 'reactflow';
import { routeWire } from '../../logic/wiring/routeWire';

/** Width in which a wire can be clicked or grabbed. */
const GRAB_WIDTH = 20;

const isDot = (handle: string | null | undefined): boolean => handle === 's:dot' || handle === 't:dot';

/**
 * A wire between two terminals or junctions.
 * @param props - Ends of the wire from ReactFlow
 * @returns The drawn wire
 */
function WireEdgeComponent(props: EdgeProps): React.ReactElement {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, sourceHandleId, targetHandleId } = props;
  const path = routeWire(
    { x: sourceX, y: sourceY, side: isDot(sourceHandleId) ? undefined : sourcePosition },
    { x: targetX, y: targetY, side: isDot(targetHandleId) ? undefined : targetPosition }
  );
  return <BaseEdge path={path} interactionWidth={GRAB_WIDTH} />;
}

export const WireEdge = React.memo(WireEdgeComponent);
