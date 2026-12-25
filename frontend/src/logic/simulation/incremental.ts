/**
 * @file incremental.ts
 * @description Per-caller incremental simulation session. Pure-logic canvases
 * (gates, IO, junctions, clocks, and pure-logic custom elements) are partitioned
 * into top-level connected islands and updated only within the reachable cone of
 * changed inputs. Canvases containing transistors, supplies, analog parts, boards,
 * or non-logic elements delegate to the exact full solver while still skipping
 * visual-only changes (such as dragging) when settled.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode } from '../../types';
import { sameCircuitInputs } from '../circuitCompare';
import { ELEMENT, isLogic } from '../library/elements';
import { getElementLookup, libraryVersion, perLibrary } from '../library/personalLibrary';
import { electricalEdges } from '../wiring/nets';
import { settle } from './digital';
import type { SimulateCircuit } from './digital';
import { fullSimulateWithStatus, hasAnyReading, stripReadings } from './fullSolve';

/** Top-level and nested node types that belong strictly to the pure digital logic domain. */
const PURE_LOGIC_TYPES: ReadonlySet<string> = new Set([
  'input',
  'output',
  'junction',
  'clock',
  'clockSource',
]);

/** Whether a node type is a pure-logic primitive (no supplies, transistors, analog, or boards). */
const isPureLogicType = (type: string): boolean =>
  PURE_LOGIC_TYPES.has(type) || type.endsWith('Gate');

/**
 * Recursively check whether a custom element contains only pure-logic primitives
 * and pure-logic nested elements (no transistors, supplies, ports, analog, or boards).
 * @param element - Element definition to inspect
 * @param visiting - Active element ids for cycle detection
 * @returns True when the element and all nested subcircuits are strictly pure logic
 */
function checkPureLogicElement(
  element: CustomComponentDefinition,
  visiting: Set<string>
): boolean {
  if (visiting.has(element.id)) return false;
  if (!isLogic(element)) return false;
  visiting.add(element.id);
  const lookup = getElementLookup();
  for (const part of element.subcircuit.nodes) {
    const t = part.type ?? '';
    if (isPureLogicType(t)) continue;
    if (t === ELEMENT) {
      const inner = lookup(part.data.subcircuitRef);
      if (!inner || !checkPureLogicElement(inner, visiting)) {
        visiting.delete(element.id);
        return false;
      }
      continue;
    }
    visiting.delete(element.id);
    return false;
  }
  visiting.delete(element.id);
  return true;
}

/** Library-cached pure-logic classifier for custom elements. */
const isPureLogicElement: (element: CustomComponentDefinition) => boolean = perLibrary(
  (element) => checkPureLogicElement(element, new Set()),
  false
);

/**
 * Determine whether every part on the canvas (including nested elements) is pure logic.
 * Any transistor, supply, analog part, hardware board, unmodelled part, or unknown
 * element causes this to return false so the exact full solver handles the canvas.
 * @param nodes - Canvas nodes
 * @returns True when island-isolated incremental pure-logic solving is exact
 */
function isPureLogicCanvas(nodes: DigiNode[]): boolean {
  const lookup = getElementLookup();
  for (const node of nodes) {
    const t = node.type ?? '';
    if (isPureLogicType(t)) continue;
    if (t === ELEMENT) {
      const el = lookup(node.data.subcircuitRef);
      if (el && isPureLogicElement(el)) continue;
    }
    return false;
  }
  return true;
}

/** Pre-indexed connected component of a pure-logic canvas. */
interface PureLogicIsland {
  /** Global indices into the canvas nodes array, in ascending order. */
  nodeIndices: number[];
  /** Canvas edges attached to this component (including dangling wires). */
  edges: DigiEdge[];
  /** Pre-resolved electrical edges for this component. */
  electricalEdges: DigiEdge[];
}

/** Cached session state for a pure-logic canvas. */
interface PureLogicCache {
  mode: 'pure-logic';
  edges: DigiEdge[];
  libraryVersion: number;
  resultNodes: DigiNode[];
  islands: PureLogicIsland[];
  islandOfIndex: Int32Array;
  localIndexOfGlobal: Int32Array;
  unsettledIslands: Set<number>;
}

/** Cached session state for a circuit solved by the exact full solver. */
interface FullCache {
  mode: 'full';
  edges: DigiEdge[];
  libraryVersion: number;
  timeSeconds: number;
  resultNodes: DigiNode[];
  unsettled: boolean;
}

type SessionCache = PureLogicCache | FullCache;

/**
 * Partition a pure-logic canvas into connected components, preserving any dangling
 * edge (where one endpoint id is missing) on the existing endpoint's component.
 * @param nodes - Pure-logic canvas nodes
 * @param edges - Canvas edges
 * @returns Components and global-to-local index maps
 */
function buildPureLogicIslands(
  nodes: DigiNode[],
  edges: DigiEdge[]
): {
  islands: PureLogicIsland[];
  islandOfIndex: Int32Array;
  localIndexOfGlobal: Int32Array;
} {
  const n = nodes.length;
  const parent = new Int32Array(n);
  const indexById = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    parent[i] = i;
    indexById.set(nodes[i].id, i);
  }
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    let c = i;
    while (parent[c] !== r) {
      const next = parent[c];
      parent[c] = r;
      c = next;
    }
    return r;
  };
  for (const edge of edges) {
    const a = indexById.get(edge.source);
    const b = indexById.get(edge.target);
    if (a !== undefined && b !== undefined) {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    }
  }

  const rootToIsland = new Map<number, number>();
  const islandNodeIndices: number[][] = [];
  const islandEdges: DigiEdge[][] = [];
  const islandOfIndex = new Int32Array(n);
  const localIndexOfGlobal = new Int32Array(n);

  for (let i = 0; i < n; i++) {
    const r = find(i);
    let idx = rootToIsland.get(r);
    if (idx === undefined) {
      idx = islandNodeIndices.length;
      rootToIsland.set(r, idx);
      islandNodeIndices.push([]);
      islandEdges.push([]);
    }
    localIndexOfGlobal[i] = islandNodeIndices[idx].length;
    islandOfIndex[i] = idx;
    islandNodeIndices[idx].push(i);
  }

  // Keep every edge attached to at least one existing node, including wires to missing parts.
  for (const edge of edges) {
    const a = indexById.get(edge.source);
    const b = indexById.get(edge.target);
    if (a !== undefined) {
      islandEdges[islandOfIndex[a]].push(edge);
    } else if (b !== undefined) {
      islandEdges[islandOfIndex[b]].push(edge);
    }
  }

  const islands: PureLogicIsland[] = islandNodeIndices.map((nodeIndices, idx) => {
    const compNodes = nodeIndices.map((g) => nodes[g]);
    const compEdges = islandEdges[idx];
    const elecEdges = compEdges.length > 0 ? electricalEdges(compNodes, compEdges) : compEdges;
    return { nodeIndices, edges: compEdges, electricalEdges: elecEdges };
  });

  return { islands, islandOfIndex, localIndexOfGlobal };
}

/**
 * Run digital settling on one pure-logic island and strip any stale analog readings
 * on outputs or custom elements.
 * @param island - Pre-indexed pure-logic component
 * @param allNodes - Full canvas nodes array
 * @param seedLocalIndices - Optional local node indices that changed since last run
 * @returns Solved nodes for this island and whether relaxation stayed unsettled
 */
function simulatePureLogicIsland(
  island: PureLogicIsland,
  allNodes: DigiNode[],
  seedLocalIndices: readonly number[] | undefined
): { nodes: DigiNode[]; unsettled: boolean } {
  const compNodes = island.nodeIndices.map((g) => allNodes[g]);
  const unsettledOut = { value: false };
  // Digital pass always runs at t=0 to match PR 54 / PR 56 clock semantics.
  const settled = settle(compNodes, island.edges, 0, [], {
    precomputedWires: island.electricalEdges,
    seedIndices: seedLocalIndices,
    unsettledOut,
  });

  let cleaned: DigiNode[] | null = null;
  for (let i = 0; i < settled.length; i++) {
    const node = settled[i];
    const t = node.type ?? '';
    if ((t === ELEMENT || t === 'output') && hasAnyReading(node)) {
      if (!cleaned) cleaned = settled.slice();
      cleaned[i] = stripReadings(node);
    }
  }
  return { nodes: cleaned ?? settled, unsettled: unsettledOut.value };
}

/**
 * Create an isolated incremental simulation session. Each caller (such as the main
 * canvas hook or a truth-table solver) owns its own session so unrelated solves never
 * interfere with or wipe another caller's cached graph state.
 *
 * @returns Stateful SimulateCircuit function bound to this session
 */
export function createSimulationSession(): SimulateCircuit {
  let cache: SessionCache | null = null;

  return (nodes: DigiNode[], edges: DigiEdge[], timeSeconds = 0): DigiNode[] => {
    const libVer = libraryVersion();

    // Visual-only no-op fast path (e.g. dragging or selecting nodes when settled).
    if (
      cache &&
      cache.libraryVersion === libVer &&
      sameCircuitInputs(cache.resultNodes, nodes, cache.edges, edges)
    ) {
      if (cache.mode === 'pure-logic' && cache.unsettledIslands.size === 0) {
        cache.resultNodes = nodes;
        return nodes;
      }
      if (cache.mode === 'full' && !cache.unsettled && cache.timeSeconds === timeSeconds) {
        cache.resultNodes = nodes;
        return nodes;
      }
    }

    // Incremental pure-logic path: same wiring, same library, same node ids/types.
    if (
      cache &&
      cache.mode === 'pure-logic' &&
      cache.edges === edges &&
      cache.libraryVersion === libVer &&
      cache.resultNodes.length === nodes.length
    ) {
      let sameTopology = true;
      let stillPureLogic = true;
      const changedGlobal: number[] = [];
      const prev = cache.resultNodes;
      const lookup = getElementLookup();

      for (let i = 0; i < nodes.length; i++) {
        const cur = nodes[i];
        const old = prev[i];
        if (cur.id !== old.id || cur.type !== old.type) {
          sameTopology = false;
          break;
        }
        if (cur.data !== old.data) {
          changedGlobal.push(i);
          if (cur.type === ELEMENT && cur.data.subcircuitRef !== old.data.subcircuitRef) {
            const el = lookup(cur.data.subcircuitRef);
            if (!el || !isPureLogicElement(el)) {
              stillPureLogic = false;
              break;
            }
          }
        }
      }

      if (sameTopology && stillPureLogic) {
        const dirtyByIsland = new Map<number, number[]>();
        const addSeed = (islandIdx: number, localIdx?: number): void => {
          let list = dirtyByIsland.get(islandIdx);
          if (!list) {
            list = [];
            dirtyByIsland.set(islandIdx, list);
          }
          if (localIdx !== undefined) list.push(localIdx);
        };

        for (const gIdx of changedGlobal) {
          addSeed(cache.islandOfIndex[gIdx], cache.localIndexOfGlobal[gIdx]);
        }
        cache.unsettledIslands.forEach((idx) => addSeed(idx));

        if (dirtyByIsland.size === 0) {
          cache.resultNodes = nodes;
          return nodes;
        }

        let outNodes: DigiNode[] | null = null;
        const nextUnsettled = new Set<number>();

        dirtyByIsland.forEach((seeds, islandIdx) => {
          const island = (cache as PureLogicCache).islands[islandIdx];
          const useSeeds =
            seeds.length > 0 && !(cache as PureLogicCache).unsettledIslands.has(islandIdx)
              ? seeds
              : undefined;
          const solved = simulatePureLogicIsland(island, nodes, useSeeds);
          if (solved.unsettled) nextUnsettled.add(islandIdx);
          for (let k = 0; k < island.nodeIndices.length; k++) {
            const gIdx = island.nodeIndices[k];
            if (solved.nodes[k] !== nodes[gIdx]) {
              if (!outNodes) outNodes = nodes.slice();
              outNodes[gIdx] = solved.nodes[k];
            }
          }
        });

        const finalResult = outNodes ?? nodes;
        cache = {
          ...cache,
          resultNodes: finalResult,
          unsettledIslands: nextUnsettled,
        };
        return finalResult;
      }
    }

    // Cold / topology-changed solve: pure-logic islands or exact full solve.
    if (isPureLogicCanvas(nodes)) {
      const { islands, islandOfIndex, localIndexOfGlobal } = buildPureLogicIslands(nodes, edges);
      let outNodes: DigiNode[] | null = null;
      const unsettledIslands = new Set<number>();

      for (let idx = 0; idx < islands.length; idx++) {
        const island = islands[idx];
        const solved = simulatePureLogicIsland(island, nodes, undefined);
        if (solved.unsettled) unsettledIslands.add(idx);
        for (let k = 0; k < island.nodeIndices.length; k++) {
          const gIdx = island.nodeIndices[k];
          if (solved.nodes[k] !== nodes[gIdx]) {
            if (!outNodes) outNodes = nodes.slice();
            outNodes[gIdx] = solved.nodes[k];
          }
        }
      }

      const finalResult = outNodes ?? nodes;
      cache = {
        mode: 'pure-logic',
        edges,
        libraryVersion: libVer,
        resultNodes: finalResult,
        islands,
        islandOfIndex,
        localIndexOfGlobal,
        unsettledIslands,
      };
      return finalResult;
    }

    const solved = fullSimulateWithStatus(nodes, edges, timeSeconds);
    cache = {
      mode: 'full',
      edges,
      libraryVersion: libVer,
      timeSeconds,
      resultNodes: solved.nodes,
      unsettled: solved.unsettled,
    };
    return solved.nodes;
  };
}
