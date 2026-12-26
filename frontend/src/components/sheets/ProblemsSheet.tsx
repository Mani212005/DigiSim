/**
 * @file ProblemsSheet.tsx
 * @description What is wrong with the circuit, in a few words each. A click goes to the part.
 */

import React, { useMemo } from 'react';
import type { DigiEdge, DigiNode } from '../../types';
import { autoFixCircuit, detectCircuitIssues, isFixable } from '../hud/problems';

interface ProblemsSheetProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  goTo: (id: string) => void;
  /** Left out while the circuit may only be looked at. */
  onFix?: (nodes: DigiNode[], edges: DigiEdge[]) => void;
}

/** The problems of the circuit on the canvas. */
export function ProblemsSheet({ nodes, edges, goTo, onFix }: ProblemsSheetProps): React.ReactElement {
  const problems = useMemo(() => detectCircuitIssues(nodes, edges), [nodes, edges]);
  const fixable = problems.filter(isFixable).length;
  if (problems.length === 0) return <p>No problems.</p>;
  return (
    <>
      <ul className="problems">
        {problems.map(({ id, message, nodeId }) => (
          <li key={id}>
            <button type="button" onClick={() => nodeId && goTo(nodeId)}>
              <svg viewBox="0 0 36 12" aria-hidden="true"><path d="M1 6H11M13 2L15 10" /><path className="problems__loose" d="M35 6H25M21 2L23 10" /></svg>
              {message}
            </button>
          </li>
        ))}
      </ul>
      {onFix && fixable > 0 && (
        <button
          type="button"
          className="problems__fix"
          data-testid="health-autofix-btn"
          title="Connect open inputs to ground, and the bulk of transistors to their supply"
          onClick={() => {
            const fixed = autoFixCircuit(nodes, edges, problems);
            onFix(fixed.nodes, fixed.edges);
          }}
        >
          {`Fix ${fixable} ${fixable === 1 ? 'problem' : 'problems'}`}
        </button>
      )}
    </>
  );
}
