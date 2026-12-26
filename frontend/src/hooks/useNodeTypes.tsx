/**
 * @file useNodeTypes.tsx
 * @description Which component draws each type of part on the canvas.
 */

import React, { useMemo } from 'react';
import type { NodeProps, NodeTypes } from 'reactflow';
import CustomComponentNode from '../components/nodes/CustomComponentNode';
import SubcktNode from '../components/nodes/SubcktNode';
import { InputNode, OutputNode } from '../components/parts/IoNode';
import { PartNode } from '../components/parts/PartNode';
import HardwareNode from '../nodes/HardwareNode';
import JunctionNode from '../nodes/JunctionNode';
import type { NodeData, UpdateNodeData } from '../types';
import { CIRCUIT_ART } from '../ui/parts/circuitArt';
import type { useLibrary } from './useLibrary';

/** Every type that needs nothing but its own data. */
export const PART_TYPES: NodeTypes = {
  ...Object.fromEntries(Object.keys(CIRCUIT_ART).map((type) => [type, PartNode])),
  input: InputNode,
  output: OutputNode,
  junction: JunctionNode,
  subckt: SubcktNode,
  customComponent: CustomComponentNode,
};

/**
 * Build ReactFlow's table of node components. The ready-made gates are no longer offered in the
 * tray, but saved circuits that use them still open and simulate.
 * @param updateNodeData - Lets a part change its own values
 * @param libraryApi - Shared component library, for saving edited pins
 * @returns Node components by type, stable between renders
 */
export function useNodeTypes(updateNodeData: UpdateNodeData, libraryApi: ReturnType<typeof useLibrary>): NodeTypes {
  return useMemo<NodeTypes>(
    () => ({
      ...PART_TYPES,
      hardware: ({ id, data }: NodeProps<NodeData>) => (
        <HardwareNode
          id={id}
          data={data}
          updateNodeData={updateNodeData}
          onPinsSaved={(componentId, pins) => {
            // Best-effort share-back: the canvas node already has the pins.
            libraryApi.updatePins(componentId, pins).catch(() => {});
          }}
        />
      ),
    }),
    [updateNodeData, libraryApi]
  );
}
