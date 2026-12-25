/**
 * @file useNodeTypes.tsx
 * @description Which component draws each type of part on the canvas.
 */

import { useMemo } from 'react';
import type { NodeProps, NodeTypes } from 'reactflow';
import InputNode from '../nodes/InputNode';
import OutputNode from '../nodes/OutputNode';
import HardwareNode from '../nodes/HardwareNode';
import AndGateNode from '../nodes/AndGateNode';
import NotGateNode from '../nodes/NotGateNode';
import OrGateNode from '../nodes/OrGateNode';
import XorGateNode from '../nodes/XorGateNode';
import NandGateNode from '../nodes/NandGateNode';
import XnorGateNode from '../nodes/XnorGateNode';
import NorGateNode from '../nodes/NorGateNode';
import {
  AnalogSwitchNode,
  BjtNpnNode,
  BjtPnpNode,
  CapacitorNode,
  ClockSourceNode,
  GroundNode,
  InductorNode,
  LedNode,
  PortNode,
  PotentiometerNode,
  ResistorNode,
  SupplyNode,
  VSourceNode,
} from '../nodes/AnalogNodes';
import NmosNode from '../components/nodes/NmosNode';
import PmosNode from '../components/nodes/PmosNode';
import SubcktNode from '../components/nodes/SubcktNode';
import CustomComponentNode from '../components/nodes/CustomComponentNode';
import JunctionNode from '../nodes/JunctionNode';
import type { NodeData, UpdateNodeData } from '../types';
import type { useLibrary } from './useLibrary';

/**
 * Build ReactFlow's table of node components. The ready-made gates are no longer offered in the
 * palette, but saved circuits that use them still open and simulate.
 * @param updateNodeData - Lets a part change its own values
 * @param libraryApi - Shared component library, for saving edited pins
 * @returns Node components by type, stable between renders
 */
export function useNodeTypes(updateNodeData: UpdateNodeData, libraryApi: ReturnType<typeof useLibrary>): NodeTypes {
  return useMemo<NodeTypes>(
    () => ({
      junction: JunctionNode,
      input: (props: NodeProps<NodeData>) => (
        <InputNode {...props} updateNodeData={updateNodeData} />
      ),
      output: OutputNode,
      andGate: AndGateNode,
      customComponent: CustomComponentNode,
      notGate: NotGateNode,
      orGate: OrGateNode,
      xorGate: XorGateNode,
      nandGate: NandGateNode,
      xnorGate: XnorGateNode,
      norGate: NorGateNode,
      hardware: (props: NodeProps<NodeData>) => (
        <HardwareNode
          id={props.id}
          data={props.data}
          updateNodeData={updateNodeData}
          onPinsSaved={(componentId, pins) => {
            // Best-effort share-back: the canvas node already has the pins.
            libraryApi.updatePins(componentId, pins).catch(() => {});
          }}
        />
      ),
      vsource: (props: NodeProps<NodeData>) => (
        <VSourceNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      vdd: (props: NodeProps<NodeData>) => (
        <SupplyNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      ground: GroundNode,
      port: PortNode,
      clockSource: (props: NodeProps<NodeData>) => (
        <ClockSourceNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      resistor: (props: NodeProps<NodeData>) => (
        <ResistorNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      capacitor: (props: NodeProps<NodeData>) => (
        <CapacitorNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      inductor: (props: NodeProps<NodeData>) => (
        <InductorNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      led: LedNode,
      analogSwitch: (props: NodeProps<NodeData>) => (
        <AnalogSwitchNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      potentiometer: (props: NodeProps<NodeData>) => (
        <PotentiometerNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      nmos: (props: NodeProps<NodeData>) => (
        <NmosNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      pmos: (props: NodeProps<NodeData>) => (
        <PmosNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      bjtNpn: (props: NodeProps<NodeData>) => (
        <BjtNpnNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      bjtPnp: (props: NodeProps<NodeData>) => (
        <BjtPnpNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
      subckt: (props: NodeProps<NodeData>) => (
        <SubcktNode id={props.id} data={props.data} updateNodeData={updateNodeData} />
      ),
    }),
    [updateNodeData, libraryApi]
  );
}
