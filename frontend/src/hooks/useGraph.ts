/**
 * @file useGraph.ts
 * @description The graph of the canvas: whether it is open, and how a click on a wire or a pin adds a
 * line. It records while it is closed too, so that opening it shows what just happened. In its second
 * view, output against input, a click chooses the wire to measure.
 */

import { useCallback, useRef, useState } from 'react';
import { isOnNet, pickAt, pickCurrent, pickEverything, wirePicks } from '../components/graph/picks';
import type { SignalHistory, Watched } from '../logic/simulation/signalHistory';
import type { DigiEdge, DigiNode } from '../types';
import { useSignalHistory } from './useSignalHistory';

interface Options {
  nodes: DigiNode[];
  edges: DigiEdge[];
  isRunning: boolean;
  /** Names the circuit on the canvas. Another one starts an empty graph. */
  circuitKey: string;
}

/** Signals over time, or one voltage or current against the voltage of a source. */
export type GraphView = 'time' | 'sweep';

export interface Graph {
  isOpen: boolean;
  toggle: () => void;
  view: GraphView;
  setView: (view: GraphView) => void;
  /** What the second view measures. Undefined until the user chooses, or when that is gone. */
  measured?: Watched;
  measure: (what: Watched) => void;
  history: SignalHistory;
  /** The line that was asked for last. It lights up for a moment, also when it was there already. */
  pointedAt?: { id: string };
  /** For clicks on the canvas: adds a wire or a pin while the graph is open. */
  onCanvasClick: (event: React.MouseEvent) => void;
  addEverything: () => void;
  addCurrent: (node: DigiNode) => void;
  remove: (id: string) => void;
}

/** The graph of one canvas. Call this before the hook that solves the circuit. */
export function useGraph({ nodes, edges, isRunning, circuitKey }: Options): Graph {
  const [isOpen, setIsOpen] = useState(false);
  const [view, setView] = useState<GraphView>('time');
  const [measured, measure] = useState<Watched>();
  const [pointedAt, setPointedAt] = useState<{ id: string }>();
  const history = useSignalHistory(isRunning, circuitKey);
  const circuit = useRef({ nodes, edges });
  circuit.current = { nodes, edges };

  const add = useCallback(
    (one: Watched) => {
      const picks = history.watched();
      if (!picks.some(({ id }) => id === one.id)) history.watch([...picks, one]);
      setPointedAt({ id: one.id });
    },
    [history]
  );
  const onCanvasClick = useCallback(
    ({ target }: React.MouseEvent) => {
      if (!isOpen) return;
      const pin = (target as Element).closest('.react-flow__handle');
      // ReactFlow names a wire only in its test id.
      const edge = (target as Element).closest('.react-flow__edge')?.getAttribute('data-testid')?.replace(/^rf__edge-/, '');
      const asked = pin ? { nodeId: pin.getAttribute('data-nodeid') ?? '', handle: pin.getAttribute('data-handleid') } : edge;
      if (!asked) return;
      if (view === 'sweep') {
        const wire = wirePicks(circuit.current).find(({ net }) => isOnNet(net, asked));
        if (wire) measure(wire.pick);
        return;
      }
      const found = pickAt(asked, circuit.current, history.watched());
      if (found.add) add(found.add);
      else if (found.shownBy) setPointedAt({ id: found.shownBy });
    },
    [isOpen, view, history, add]
  );

  return {
    isOpen,
    toggle: useCallback(() => setIsOpen((open) => !open), []),
    view,
    setView,
    measured: measured && nodes.some(({ id }) => id === measured.nodeId) ? measured : undefined,
    measure,
    history,
    pointedAt,
    onCanvasClick,
    addEverything: useCallback(() => history.watch(pickEverything(circuit.current)), [history]),
    addCurrent: useCallback((node: DigiNode) => add(pickCurrent(node)), [add]),
    remove: useCallback((id: string) => history.watch(history.watched().filter((one) => one.id !== id)), [history]),
  };
}
