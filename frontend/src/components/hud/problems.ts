/**
 * @file problems.ts
 * @description Finds what is wrong with a circuit, says it in a few words, and repairs what can be
 * repaired without asking.
 */

import { partName, pinNode } from '../../logic/library/elements';
import { getElementLookup } from '../../logic/library/personalLibrary';
import { undrivenReason } from '../../logic/simulation/analogSolve';
import { electricalCircuit, findNets } from '../../logic/wiring/nets';
import { pinRole } from '../../logic/wiring/pins';
import type { CircuitHealthIssue, DigiEdge, DigiNode } from '../../types';

/** Why a part was not simulated, or what the solver warns of. */
function reasonOf(node: DigiNode): string {
  const warning = (node.data.simWarning ?? '').replace(/^Not simulated: /, '');
  return warning === undrivenReason(node) ? 'nothing drives the gate' : warning;
}

/** What "Fix" can repair. */
export const isFixable = ({ type }: CircuitHealthIssue): boolean => type === 'floating_input' || type === 'untied_bulk';

/**
 * Detect electrical design issues (floating pins, un-tied bulks, unconnected nodes, outputs that
 * drive the same wire).
 *
 * @param canvasNodes - Canvas nodes
 * @param canvasEdges - Canvas edges
 * @returns List of detected issues
 */
export function detectCircuitIssues(canvasNodes: DigiNode[], canvasEdges: DigiEdge[]): CircuitHealthIssue[] {
  const lookup = getElementLookup();
  const { nodes, edges } = electricalCircuit(canvasNodes, canvasEdges);
  const issues: CircuitHealthIssue[] = [];

  const targetEdges = new Map<string, Set<string>>();
  const tiedBulkNodes = new Set<string>();
  const nodeConnectedEdges = new Set<string>();
  for (const edge of edges) {
    let handles = targetEdges.get(edge.target);
    if (!handles) {
      handles = new Set();
      targetEdges.set(edge.target, handles);
    }
    handles.add(edge.targetHandle || 'in');
    nodeConnectedEdges.add(edge.source);
    nodeConnectedEdges.add(edge.target);
    if (edge.targetHandle === 'b' || edge.targetHandle === 't:b') tiedBulkNodes.add(edge.target);
    if (edge.sourceHandle === 'b' || edge.sourceHandle === 's:b') tiedBulkNodes.add(edge.source);
  }

  for (const node of nodes) {
    const t = node.type ?? '';

    // 1. Check for un-tied MOSFET bulks
    if (t === 'nmos' || t === 'pmos') {
      if (node.data.autoBulk === false && !tiedBulkNodes.has(node.id)) {
        issues.push({
          id: `untied-bulk-${node.id}`,
          type: 'untied_bulk',
          nodeId: node.id,
          message: `${node.data.label || t.toUpperCase()}: the bulk is not connected`,
        });
      }
    }

    // 2. Check for floating 2-input logic gate inputs
    if (['andGate', 'orGate', 'nandGate', 'norGate', 'xorGate', 'xnorGate'].includes(t)) {
      const inputs = targetEdges.get(node.id) ?? new Set();
      for (const pin of ['a', 'b']) {
        if (inputs.has(pin)) continue;
        issues.push({
          id: `float-in-${pin}-${node.id}`,
          type: 'floating_input',
          nodeId: node.id,
          handleId: pin,
          message: `${node.data.label}: nothing drives input ${pin.toUpperCase()}`,
        });
      }
    } else if (t === 'notGate' || t === 'output' || (t === 'led' && nodeConnectedEdges.has(node.id))) {
      const inputs = targetEdges.get(node.id) ?? new Set();
      if (inputs.size === 0) {
        issues.push({
          id: `float-in-${node.id}`,
          // An LED needs a current: ground on its open end repairs nothing.
          type: t === 'led' ? 'floating_node' : 'floating_input',
          nodeId: node.id,
          message: `${node.data.label}: nothing drives it`,
        });
      }
    }

    // An element needs every input, and its definition.
    if (t === 'customComponent') {
      const element = lookup(node.data.subcircuitRef);
      if (!element) {
        issues.push({
          id: `missing-${node.id}`,
          type: 'missing_element',
          nodeId: node.id,
          message: `${node.data.label} is not in this browser's library`,
        });
      }
      const inputs = targetEdges.get(node.id) ?? new Set();
      for (const { id, label, type } of element?.pins ?? []) {
        const isRail = type === 'INPUT' && pinNode(element!, id)?.type !== 'input';
        if (type !== 'INPUT' || isRail || inputs.has(`t:${id}`)) continue;
        issues.push({
          id: `float-in-${id}-${node.id}`,
          type: 'floating_input',
          nodeId: node.id,
          handleId: `t:${id}`,
          message: `${partName(node)}: nothing drives ${label}`,
        });
      }
    }

    // 3. Isolated node with zero connections (excluding standalone voltage sources or grounds)
    if (!nodeConnectedEdges.has(node.id) && issues[issues.length - 1]?.nodeId !== node.id && !['ground', 'vsource', 'vdd'].includes(t)) {
      issues.push({
        id: `float-node-${node.id}`,
        type: 'floating_node',
        nodeId: node.id,
        message: `${node.data.label}: not connected`,
      });
    }

    // 4. Overcurrent warning from solver
    if (node.data.simWarning) {
      issues.push({
        id: `warning-${node.id}`,
        type: 'overcurrent',
        nodeId: node.id,
        message: `${node.data.label}: ${reasonOf(node)}`,
      });
    }
  }

  // 5. Outputs wired together: they agree only by luck
  const byId = new Map(canvasNodes.map((node) => [node.id, node]));
  for (const { pins } of findNets(canvasNodes, canvasEdges, lookup)) {
    const drivers = pins.filter((pin) => pinRole(byId.get(pin.nodeId)!, pin, lookup) === 'out').map(({ nodeId }) => byId.get(nodeId)!);
    if (drivers.length < 2) continue;
    issues.push({
      id: `conflict-${drivers.map(({ id }) => id).join('-')}`,
      type: 'driver_conflict',
      nodeId: drivers[0].id,
      message: `${drivers.map(({ data }) => data.label).join(' and ')} drive the same wire`,
    });
  }

  return issues;
}

/**
 * Auto-fix detected circuit health issues:
 * 1. Enables autoBulk on all MOSFET nodes so bulk substrate terminals tie to VSS/VDD.
 * 2. Adds default ground/logic connections or ties floating inputs.
 *
 * @param nodes - Current nodes
 * @param edges - Current edges
 * @param issues - Detected issues
 * @returns Fixed nodes and edges
 */
export function autoFixCircuit(
  nodes: DigiNode[],
  edges: DigiEdge[],
  issues: CircuitHealthIssue[]
): { nodes: DigiNode[]; edges: DigiEdge[]; fixedCount: number } {
  let fixedCount = 0;

  // 1. Auto-tie all MOSFET bulks
  const updatedNodes = nodes.map((node) => {
    if (node.type === 'nmos' || node.type === 'pmos') {
      if (node.data.autoBulk !== true) {
        fixedCount++;
        return {
          ...node,
          data: {
            ...node.data,
            autoBulk: true,
          },
        };
      }
    }
    return node;
  });

  // 2. Tie floating logic inputs to existing ground or default 0
  const updatedEdges = [...edges];
  const floatingInputs = issues.filter((i) => i.type === 'floating_input');

  if (floatingInputs.length > 0) {
    // Find or create ground reference
    let gndNode = updatedNodes.find((n) => n.type === 'ground');
    if (!gndNode) {
      gndNode = {
        id: `gnd-autofix-${Date.now()}`,
        type: 'ground',
        position: { x: 40, y: 350 },
        data: { label: 'GND (Auto-Tied)', value: 0 },
      };
      updatedNodes.push(gndNode);
    }

    floatingInputs.forEach((issue, idx) => {
      if (issue.nodeId && gndNode) {
        const edgeId = `e-autofix-${gndNode.id}-${issue.nodeId}-${issue.handleId || idx}`;
        if (!updatedEdges.some((e) => e.target === issue.nodeId && e.targetHandle === issue.handleId)) {
          updatedEdges.push({
            id: edgeId,
            source: gndNode.id,
            target: issue.nodeId,
            sourceHandle: 's:gnd',
            targetHandle: issue.handleId || null,
          });
          fixedCount++;
        }
      }
    });
  }

  return { nodes: updatedNodes, edges: updatedEdges, fixedCount };
}
