/**
 * @file CircuitHealthBar.tsx
 * @description Status ribbon at the top of the canvas showing whether every part was
 * simulated, the solved transistor operating regions (NMOS/PMOS Saturation/Triode/Cutoff),
 * and 1-Click Auto-Fix for floating inputs and un-tied bulk substrate handles.
 */

import React, { useMemo, useRef, useState } from 'react';
import { sameCircuitInputs, sameHealthNode, sameNodes, sameRegionNode } from '../../logic/circuitCompare';
import { SHOWN_CYCLES_PER_SECOND } from '../../logic/simulation/clocks';
import { partName, pinNode } from '../../logic/library/elements';
import { getElementLookup, libraryVersion } from '../../logic/library/personalLibrary';
import { electricalCircuit, findNets } from '../../logic/wiring/nets';
import { pinRole } from '../../logic/wiring/pins';
import { HighVoltsControl } from './HighVoltsControl';
import type {
  CircuitHealthBarProps,
  CircuitHealthIssue,
  DigiEdge,
  DigiNode,
  TransistorRegionSummary,
} from '../../types';
import './CircuitHealthBar.css';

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
          message: `Un-tied bulk handle on ${node.data.label || t.toUpperCase()}`,
        });
      }
    }

    // 2. Check for floating 2-input logic gate inputs
    if (['andGate', 'orGate', 'nandGate', 'norGate', 'xorGate', 'xnorGate'].includes(t)) {
      const inputs = targetEdges.get(node.id) ?? new Set();
      if (!inputs.has('a')) {
        issues.push({
          id: `float-in-a-${node.id}`,
          type: 'floating_input',
          nodeId: node.id,
          handleId: 'a',
          message: `Floating input pin A on ${node.data.label}`,
        });
      }
      if (!inputs.has('b')) {
        issues.push({
          id: `float-in-b-${node.id}`,
          type: 'floating_input',
          nodeId: node.id,
          handleId: 'b',
          message: `Floating input pin B on ${node.data.label}`,
        });
      }
    } else if (t === 'notGate' || t === 'output' || t === 'led') {
      const inputs = targetEdges.get(node.id) ?? new Set();
      if (inputs.size === 0) {
        issues.push({
          id: `float-in-${node.id}`,
          type: 'floating_input',
          nodeId: node.id,
          message: `Floating input on ${node.data.label}`,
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
          message: `Floating input pin ${label} on ${partName(node)}`,
        });
      }
    }

    // 3. Isolated node with zero connections (excluding standalone voltage sources or grounds)
    if (!nodeConnectedEdges.has(node.id) && !['ground', 'vsource', 'vdd'].includes(t)) {
      issues.push({
        id: `float-node-${node.id}`,
        type: 'floating_node',
        nodeId: node.id,
        message: `Isolated floating node: ${node.data.label}`,
      });
    }

    // 4. Overcurrent warning from solver
    if (node.data.simWarning) {
      issues.push({
        id: `warning-${node.id}`,
        type: 'overcurrent',
        nodeId: node.id,
        message: `${node.data.label}: ${node.data.simWarning}`,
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
 * Summarize active operating regions across all NMOS and PMOS transistors.
 *
 * @param nodes - Schematic nodes
 * @returns TransistorRegionSummary
 */
export function summarizeTransistorRegions(nodes: DigiNode[]): TransistorRegionSummary {
  const nmos = { saturation: 0, triode: 0, cutoff: 0, total: 0 };
  const pmos = { saturation: 0, triode: 0, cutoff: 0, total: 0 };

  for (const node of nodes) {
    const t = node.type ?? '';
    if (t === 'nmos') {
      nmos.total++;
      if (node.data.region === 'Saturation') nmos.saturation++;
      else if (node.data.region === 'Triode') nmos.triode++;
      else if (node.data.region === 'Cutoff') nmos.cutoff++;
    } else if (t === 'pmos') {
      pmos.total++;
      if (node.data.region === 'Saturation') pmos.saturation++;
      else if (node.data.region === 'Triode') pmos.triode++;
      else if (node.data.region === 'Cutoff') pmos.cutoff++;
    }
  }

  let summaryText = '';
  const fets = nmos.total + pmos.total;
  const solved = [nmos, pmos].reduce((sum, t) => sum + t.saturation + t.triode + t.cutoff, 0);
  // Logic simulation omits regions. The graph solves DC separately.
  if (solved < fets) return { nmos, pmos, summaryText: '' };

  if (nmos.total > 0 && pmos.total > 0) {
    summaryText = `NMOS: ${nmos.saturation} Sat${nmos.triode ? `, ${nmos.triode} Lin` : ''} | PMOS: ${pmos.saturation} Sat${pmos.triode ? `, ${pmos.triode} Lin` : ''}`;
  } else if (nmos.total > 0) {
    summaryText = `NMOS: ${nmos.saturation} Saturation, ${nmos.triode} Triode`;
  } else if (pmos.total > 0) {
    summaryText = `PMOS: ${pmos.saturation} Saturation, ${pmos.triode} Triode`;
  } else {
    const gateCount = nodes.filter((n) => (n.type ?? '').endsWith('Gate')).length;
    summaryText = gateCount > 0 ? `Logic: ${gateCount} Gates Active` : '';
  }

  return { nmos, pmos, summaryText };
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

/**
 * Circuit Health & Convergence Diagnostic Ribbon Component.
 *
 * @param props - Schematic nodes, edges, auto-fix handler, and simulator metadata
 * @returns The status line
 */
export function CircuitHealthBar({
  nodes,
  edges,
  onAutoFix,
  paused = false,
  fastestClock,
  isTableOpen = false,
  onToggleTable,
}: CircuitHealthBarProps): React.ReactElement {
  const [fixedCount, setFixedCount] = useState(0);
  const libVer = libraryVersion();
  const issuesCacheRef = useRef<{
    nodes: DigiNode[];
    edges: DigiEdge[];
    libVer: number;
    issues: CircuitHealthIssue[];
  } | null>(null);
  const regionsCacheRef = useRef<{
    nodes: DigiNode[];
    regions: TransistorRegionSummary;
    notSimulated: number;
  } | null>(null);

  const issues = useMemo(() => {
    const prev = issuesCacheRef.current;
    if (prev && prev.libVer === libVer && sameCircuitInputs(prev.nodes, nodes, prev.edges, edges, sameHealthNode)) {
      return prev.issues;
    }
    const next = detectCircuitIssues(nodes, edges);
    issuesCacheRef.current = { nodes, edges, libVer, issues: next };
    return next;
  }, [nodes, edges, libVer]);

  const { regions, notSimulated } = useMemo(() => {
    const prev = regionsCacheRef.current;
    if (prev && sameNodes(prev.nodes, nodes, sameRegionNode)) {
      return prev;
    }
    const next = {
      nodes,
      regions: summarizeTransistorRegions(nodes),
      notSimulated: nodes.filter(({ data }) => data.notSimulated).length,
    };
    regionsCacheRef.current = next;
    return next;
  }, [nodes]);

  const fixable = useMemo(
    () => issues.filter(({ type }) => type === 'floating_input' || type === 'untied_bulk'),
    [issues]
  );
  const hasTable = ['input', 'output'].every((kind) => nodes.some(({ type }) => type === kind));
  // A canvas without any wire is a start, not a mistake.
  const isUnwired = edges.length === 0 && issues.length > 0 && issues.every(({ type }) => type.startsWith('floating_'));

  // The number of issues says it then: "Simulated" beside it would sound as if all was well.
  const isSimulationShown = nodes.length > 0 && (paused || (!isUnwired && (notSimulated > 0 || issues.length === 0)));

  const handleAutoFixClick = (): void => {
    const result = autoFixCircuit(nodes, edges, issues);
    if (onAutoFix) {
      onAutoFix(result.nodes, result.edges);
    }
    setFixedCount(result.fixedCount);
    setTimeout(() => setFixedCount(0), 3000);
  };

  return (
    <div className="circuit-health-bar" data-testid="circuit-health-bar">
      <div className="health-section-center">
        {isSimulationShown && (
          <span
            className={`convergence-badge convergence--${paused ? 'stepping' : notSimulated ? 'unconverged' : 'converged'}`}
            data-testid="health-simulation"
          >
            {paused
              ? 'Paused'
              : notSimulated
                ? `${notSimulated} part${notSimulated === 1 ? '' : 's'} not simulated`
                : 'Simulated'}
          </span>
        )}

        {fastestClock !== undefined && (
          <span
            className="convergence-badge convergence--converged"
            data-testid="health-clock-speed"
            title={`The ${fastestClock} MHz clock is shown at ${SHOWN_CYCLES_PER_SECOND} cycle per second. Slower clocks keep their ratio to it.`}
          >
            Slow motion: {fastestClock} MHz clock at {SHOWN_CYCLES_PER_SECOND} cycle per second
          </span>
        )}

        <span>
          {nodes.length} {nodes.length === 1 ? 'part' : 'parts'}
        </span>

        <HighVoltsControl nodes={nodes} onChange={(changed) => onAutoFix?.(changed, edges)} />

        {regions.summaryText && (
          <span className="transistor-region-summary" data-testid="health-transistor-regions">
            {regions.summaryText}
          </span>
        )}
      </div>

      {/* Right Group: Health Status & 1-Click Auto-Fix */}
      <div className="health-section-right">
        {fixedCount > 0 ? (
          <span className="autofix-btn autofix-btn--success" data-testid="health-fixed-badge">
            Fixed {fixedCount}
          </span>
        ) : isUnwired ? (
          <span data-testid="health-unwired">Not wired yet</span>
        ) : fixable.length > 0 ? (
          <button
            className="autofix-btn"
            onClick={handleAutoFixClick}
            data-testid="health-autofix-btn"
            title={`${fixable.length} issue(s) can be fixed: ${fixable.map((i) => i.message).join(', ')}`}
          >
            Fix {fixable.length} issue{fixable.length === 1 ? '' : 's'}
          </button>
        ) : issues.length > 0 ? (
          <span
            className="convergence-badge convergence--stepping"
            data-testid="health-issues"
            title={issues.map((i) => i.message).join(', ')}
          >
            {issues.length} issue{issues.length === 1 ? '' : 's'}
          </span>
        ) : (
          <span className="health-status-ok" data-testid="health-clean-badge">
            No problems
          </span>
        )}
      </div>

      {onToggleTable && hasTable && (
        <button type="button" className="show-sheet" aria-pressed={isTableOpen} onClick={onToggleTable}>
          Table <kbd>T</kbd>
        </button>
      )}
    </div>
  );
}

export default React.memo(CircuitHealthBar);
