/**
 * @file GraphPanel.tsx
 * @description The graph beside the canvas, with two views: signals over time, and one voltage or
 * current against the voltage of a source.
 */

import React from 'react';
import type { Graph, GraphView } from '../../hooks/useGraph';
import { useSignals } from '../../hooks/useSignalHistory';
import type { DigiEdge, DigiNode } from '../../types';
import { Icon } from '../../ui/Icon';
import { SweepGraph } from './SweepGraph';
import { TimeGraph } from './TimeGraph';
import '../../ui/sidePanel.css';
import './GraphPanel.css';

const VIEWS: [GraphView, string][] = [['time', 'Over time'], ['sweep', 'Output against input']];

interface GraphPanelProps {
  graph: Graph;
  isRunning: boolean;
  onToggleRun: () => void;
  fastestClock?: number;
  /** The one part that is selected, whose current can be added. */
  selected?: DigiNode;
  nodes: DigiNode[];
  edges: DigiEdge[];
}

/**
 * The graph beside the canvas.
 * @param props - The recorded signals, and the circuit
 * @returns The panel
 */
export function GraphPanel({ graph, isRunning, onToggleRun, fastestClock, selected, nodes, edges }: GraphPanelProps): React.ReactElement {
  const { history, view, setView } = graph;
  const isEmpty = useSignals(history).length === 0;
  return (
    <section className={`side-panel graph graph--${view}`} aria-label="Graph">
      <header className="side-panel__head">
        <h2>Graph</h2>
        {view === 'time' && (
          <>
            <button type="button" onClick={onToggleRun} title="Run or pause everything (Space)">
              <Icon name={isRunning ? 'pause' : 'play'} size={14} />
              {isRunning ? 'Pause' : 'Run'}
            </button>
            <button type="button" onClick={history.restart} disabled={isEmpty}>Clear</button>
          </>
        )}
        <button type="button" className="side-panel__close" aria-label="Close the graph" onClick={graph.toggle}>
          <Icon name="close" size={16} />
        </button>
      </header>
      <div className="side-panel__views" role="group" aria-label="What the graph shows">
        {VIEWS.map(([name, words]) => (
          <button key={name} type="button" aria-pressed={view === name} onClick={() => setView(name)}>{words}</button>
        ))}
      </div>
      {view === 'time' ? (
        <TimeGraph graph={graph} isRunning={isRunning} fastestClock={fastestClock} selected={selected} nodes={nodes} hasWires={edges.length > 0} />
      ) : (
        <SweepGraph nodes={nodes} edges={edges} measured={graph.measured} onMeasure={graph.measure} />
      )}
    </section>
  );
}
