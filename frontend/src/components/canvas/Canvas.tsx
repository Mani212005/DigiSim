/**
 * @file Canvas.tsx
 * @description The drawing area: ReactFlow with DigiSim's wires, its map and its dots, and what
 * dragging does with each tool.
 */

import React, { useMemo } from 'react';
import ReactFlow, { Background, BackgroundVariant, ConnectionMode, MiniMap, SelectionMode, useStore } from 'reactflow';
import type { ReactFlowProps } from 'reactflow';
import type { CanvasTools } from '../../hooks/useCanvasTools';
import type { WireGuide as Guide } from '../../hooks/useWiring';
import { CanvasContext } from './CanvasContext';
import type { CanvasContents } from './CanvasContext';
import { useNamePlaces } from './useNamePlaces';
import { WireEdge } from './WireEdge';
import { WireGuide } from './WireGuide';

const NOTHING: never[] = [];
const EDGE_TYPES = { wire: WireEdge };
/** A circuit of more parts than this gets a small map in the corner. */
const MAP_FROM_PARTS = 12;
/** Below this zoom the small words cannot be read, so they are left out. */
const FAR = 0.45;

interface CanvasProps extends Pick<ReactFlowProps, 'nodes' | 'edges' | 'nodeTypes' | 'onNodesChange' | 'onEdgesChange' | 'onInit' | 'onMove' | 'onNodeDoubleClick' | 'onConnect' | 'onConnectStart' | 'onConnectEnd' | 'connectOnClick'>, CanvasContents {
  tools: CanvasTools;
  isTouch: boolean;
  /** Everything may be looked at and used, but not changed. */
  isReadOnly: boolean;
  /** The wire being drawn. */
  guide: Guide | null;
  onDragStart: () => void;
  onDragStop: () => void;
}

/**
 * The drawing area.
 * @param props - The circuit, how it looks, and what to do with changes
 * @returns ReactFlow, set up for circuits
 */
export function Canvas({ tools, isTouch, isReadOnly, guide, onDragStart, onDragStop, levels, isReal, updateNodeData, ...flow }: CanvasProps): React.ReactElement {
  const names = useNamePlaces(flow.nodes ?? NOTHING, flow.edges ?? NOTHING);
  const contents = useMemo(() => ({ levels, isReal, updateNodeData, names }), [levels, isReal, updateNodeData, names]);
  const isFar = useStore(({ transform }) => transform[2] < FAR);
  const { tool, isFingerSelecting } = tools;
  const isSelecting = isTouch ? isFingerSelecting : tool === 'select';
  // A finger moves the view unless it selects. A mouse does with the pan tool, or its other buttons.
  const panOnDrag = isTouch ? !isFingerSelecting : tool === 'pan' ? [0, 1, 2] : [1, 2];
  const classes = [`is-tool-${tool}`, isReal && 'is-real', isFar && 'is-far', guide && 'is-wiring'];

  return (
    <CanvasContext.Provider value={contents}>
      <ReactFlow
        {...flow}
        className={classes.filter(Boolean).join(' ')}
        edgeTypes={EDGE_TYPES}
        onNodeDragStart={onDragStart}
        onNodeDragStop={onDragStop}
        onSelectionDragStart={onDragStart}
        onSelectionDragStop={onDragStop}
        nodeDragThreshold={3}
        // Loose mode lets a wire end on either handle of a pin that goes both ways.
        connectionMode={ConnectionMode.Loose}
        minZoom={0.02}
        maxZoom={10}
        panOnScroll={!isTouch}
        zoomOnPinch
        selectionOnDrag={isSelecting}
        panOnDrag={panOnDrag}
        selectionMode={SelectionMode.Partial}
        multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
        deleteKeyCode={null} // The shortcuts delete, so that wires heal and undo works.
        nodesDraggable={!isReadOnly && tool === 'select'}
        // Parts that cannot be dragged lose ReactFlow's "nopan" class, and a double-click would zoom
        // instead of reaching the part.
        zoomOnDoubleClick={!isReadOnly && tool === 'select'}
        nodesConnectable={!isReadOnly}
        proOptions={{ hideAttribution: true }}
      >
        {(flow.nodes?.length ?? 0) > MAP_FROM_PARTS && (
          <MiniMap position="bottom-left" pannable zoomable nodeClassName={({ data }) => (data?.value === 1 ? 'is-high' : '')} />
        )}
        <WireGuide guide={guide} />
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} />
      </ReactFlow>
    </CanvasContext.Provider>
  );
}
