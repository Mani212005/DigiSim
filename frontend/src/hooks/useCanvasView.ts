/**
 * @file useCanvasView.ts
 * @description Canvas view-derived state: selection lists, lazy viewport tracking
 * (only re-rendering when a selection toolbar is active), cached styled edges for
 * ReactFlow, and drag-move undo checkpoints.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { Viewport } from 'reactflow';
import { circuitLevels, NO_LEVELS } from '../components/canvas/levels';
import { drawnWires } from '../components/canvas/drawnWires';
import type { DrawnWiresCache } from '../components/canvas/drawnWires';
import { sameCircuitInputs } from '../logic/circuitCompare';
import { newId } from '../logic/circuitIds';
import { duplicate, remove } from '../logic/wiring/editWires';
import { isJunction } from '../logic/wiring/pins';
import type { DigiEdge, DigiNode, ProjectState } from '../types';

interface CanvasViewOptions {
  nodes: DigiNode[];
  edges: DigiEdge[];
  guideEdgeId?: string;
  canvasCircuit: MutableRefObject<ProjectState>;
  checkpoint: (before?: ProjectState) => void;
  editCircuit: (circuit: ProjectState) => void;
}

/**
 * Manage canvas viewport tracking, selection memos, cached styled wires, and drag undo.
 * @param options - Current nodes/edges, active wire-guide target, circuit ref, and checkpoint callback
 * @returns View state, styled edges, and ReactFlow handlers
 */
export function useCanvasView({
  nodes,
  edges,
  guideEdgeId,
  canvasCircuit,
  checkpoint,
  editCircuit,
}: CanvasViewOptions) {
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const viewportRef = useRef<Viewport>({ x: 0, y: 0, zoom: 1 });
  const hasSelectionRef = useRef(false);

  const selectedNodes = useMemo(() => nodes.filter((n) => n.selected), [nodes]);
  const selectedParts = useMemo(
    () => selectedNodes.filter((node) => !isJunction(node)),
    [selectedNodes]
  );
  const selectedEdges = useMemo(() => edges.filter((e) => e.selected), [edges]);

  const selectionAnchorNodes = useMemo(
    () =>
      selectedNodes.length > 0
        ? selectedNodes
        : nodes.filter(({ id }) =>
            selectedEdges.some(({ source, target }) => source === id || target === id)
          ),
    [selectedNodes, selectedEdges, nodes]
  );

  const hasSelection = selectedNodes.length > 0 || selectedEdges.length > 0;
  hasSelectionRef.current = hasSelection;
  useEffect(() => {
    if (hasSelection) setViewport(viewportRef.current);
  }, [hasSelection]);

  const handleViewportMove = useCallback((_: unknown, vp: Viewport) => {
    viewportRef.current = vp;
    if (hasSelectionRef.current) setViewport(vp);
  }, []);

  // Moving or selecting a part changes no level, so the last answer stays.
  const solvedLevels = useRef({ nodes: [] as DigiNode[], edges: [] as DigiEdge[], levels: NO_LEVELS });
  const levels = useMemo(() => {
    const last = solvedLevels.current;
    if (!sameCircuitInputs(last.nodes, nodes, last.edges, edges)) {
      solvedLevels.current = { nodes, edges, levels: circuitLevels(nodes, edges) };
    }
    return solvedLevels.current.levels;
  }, [nodes, edges]);

  const drawnWiresCache = useRef<DrawnWiresCache>({ edges: [], byId: new Map() });
  const liveEdges = useMemo(
    () => drawnWires(nodes, edges, levels, guideEdgeId, drawnWiresCache.current),
    [nodes, edges, levels, guideEdgeId]
  );

  /** Moving parts is one undo step, and picking one up without moving it is none. */
  const beforeDrag = useRef<ProjectState | null>(null);
  const onDragStart = useCallback(() => {
    beforeDrag.current = canvasCircuit.current;
  }, [canvasCircuit]);
  const onDragStop = useCallback(() => {
    const before = beforeDrag.current;
    beforeDrag.current = null;
    if (!before) return;
    const positions = new Map(before.nodes.map(({ id, position }) => [id, position]));
    const hasMoved = canvasCircuit.current.nodes.some(({ id, position }) => {
      const old = positions.get(id);
      return old !== undefined && (old.x !== position.x || old.y !== position.y);
    });
    if (hasMoved) checkpoint(before);
  }, [canvasCircuit, checkpoint]);

  /** Delete the selected parts and wires. */
  const deleteSelection = useCallback(() => {
    if (selectedNodes.length + selectedEdges.length === 0) return;
    const ids = (items: { id: string }[]): Set<string> => new Set(items.map(({ id }) => id));
    editCircuit(remove(canvasCircuit.current, ids(selectedNodes), ids(selectedEdges)));
  }, [selectedNodes, selectedEdges, canvasCircuit, editCircuit]);

  /** Copy the selected parts, and the wires between them, down and to the right. */
  const duplicateSelection = useCallback(() => {
    if (selectedNodes.length === 0) return;
    const ids = new Set(selectedNodes.map(({ id }) => id));
    editCircuit(duplicate(canvasCircuit.current, ids, { x: 48, y: 48 }, newId));
  }, [selectedNodes, canvasCircuit, editCircuit]);

  return {
    viewport,
    handleViewportMove,
    selectedNodes,
    selectedParts,
    selectedEdges,
    selectionAnchorNodes,
    deleteSelection,
    duplicateSelection,
    levels,
    liveEdges,
    onDragStart,
    onDragStop,
  };
}
