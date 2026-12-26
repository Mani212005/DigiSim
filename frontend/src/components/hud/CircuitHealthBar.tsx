/**
 * @file CircuitHealthBar.tsx
 * @description Status ribbon at the top of the canvas showing whether every part was
 * simulated and the solved transistor operating regions (NMOS/PMOS Saturation/Triode/Cutoff), with
 * the buttons for the problems and the truth table.
 */

import React, { useMemo, useRef } from 'react';
import { sameCircuitInputs, sameHealthNode, sameNodes, sameRegionNode } from '../../logic/circuitCompare';
import { SHOWN_CYCLES_PER_SECOND } from '../../logic/simulation/clocks';
import { libraryVersion } from '../../logic/library/personalLibrary';
import { isJunction } from '../../logic/wiring/pins';
import { HighVoltsControl } from './HighVoltsControl';
import { detectCircuitIssues } from './problems';
import type {
  CircuitHealthBarProps,
  CircuitHealthIssue,
  DigiEdge,
  DigiNode,
  TransistorRegionSummary,
} from '../../types';
import './CircuitHealthBar.css';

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
    summaryText = gateCount > 0 ? `${gateCount} ${gateCount === 1 ? 'gate' : 'gates'}` : '';
  }

  return { nmos, pmos, summaryText };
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
  openSheet,
  onToggleSheet,
}: CircuitHealthBarProps): React.ReactElement {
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

  const hasTable = ['input', 'output'].every((kind) => nodes.some(({ type }) => type === kind));
  // A canvas without any wire is a start, not a mistake.
  const isUnwired = edges.length === 0 && issues.length > 0 && issues.every(({ type }) => type.startsWith('floating_'));

  // A dot where wires meet is no part.
  const partCount = nodes.filter((node) => !isJunction(node)).length;

  // The number of issues says it then: "Simulated" beside it would sound as if all was well.
  const isSimulationShown = nodes.length > 0 && (paused || (!isUnwired && (notSimulated > 0 || issues.length === 0)));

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
            {fastestClock} MHz in slow motion
          </span>
        )}

        <span>
          {partCount} {partCount === 1 ? 'part' : 'parts'}
        </span>

        <HighVoltsControl nodes={nodes} onChange={(changed) => onAutoFix?.(changed, edges)} />

        {regions.summaryText && (
          <span className="transistor-region-summary" data-testid="health-transistor-regions">
            {regions.summaryText}
          </span>
        )}
      </div>

      {isUnwired ? (
        <span data-testid="health-unwired">Not wired yet</span>
      ) : issues.length === 0 ? (
        <span data-testid="health-clean-badge">No problems</span>
      ) : (
        <button type="button" className="show-sheet show-sheet--problems" data-testid="health-problems" aria-pressed={openSheet === 'problems'} onClick={() => onToggleSheet?.('problems')}>
          {issues.length} {issues.length === 1 ? 'problem' : 'problems'}
        </button>
      )}

      {onToggleSheet && hasTable && (
        <button type="button" className="show-sheet" aria-pressed={openSheet === 'table'} onClick={() => onToggleSheet('table')}>
          Table <kbd>T</kbd>
        </button>
      )}
    </div>
  );
}

export default React.memo(CircuitHealthBar);
