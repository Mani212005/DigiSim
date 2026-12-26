/**
 * @file netlistIO.ts
 * @description Pure export/import logic for DigiSim's canonical JSON netlist format.
 * Export serializes the canvas into portable connectivity (components + connections);
 * import validates a netlist document and reconstructs node/edge blueprints.
 */

import type {
  DigiEdge,
  DigiNode,
  NetlistExportComponent,
  NetlistExportConnection,
  NetlistExportJSON,
  NetlistImportEdge,
  NetlistImportNode,
  NetlistImportPayload,
  NetlistParseResult,
  ProjectState,
} from '../types';
import { ANALOG_DEFAULT_DATA } from './analogDefaults';
import { openAll } from './library/elements';
import { electricalCircuit } from './wiring/nets';
import { unifySupplies } from './wiring/supplies';

const LAYER_X = 260;
const ROW_Y = 150;

/** Part types by the upper-case name that netlists use. */
const TYPE_BY_NAME = new Map(
  [
    ...Object.keys(ANALOG_DEFAULT_DATA),
    ...['input', 'output', 'ground', 'led', 'hardware', 'customComponent'],
    ...['notGate', 'andGate', 'orGate', 'nandGate', 'norGate', 'xorGate', 'xnorGate'],
  ].map((type) => [type.toUpperCase(), type])
);

function idOrder(id: string): number {
  const num = Number(id);
  return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
}

export function exportNetlist(
  canvasNodes: DigiNode[],
  canvasEdges: DigiEdge[],
  circuitName: string
): NetlistExportJSON {
  // The file has no place for the user's own elements, so it lists their parts.
  const opened = openAll({ nodes: canvasNodes, edges: canvasEdges });
  const { nodes, edges } = electricalCircuit(opened.nodes, opened.edges);
  const ordered = nodes.slice().sort((a, b) => idOrder(a.id) - idOrder(b.id));
  
  const validNodes = ordered.filter(n => n.type);
  const nodeMap = new Map(validNodes.map(n => [n.id, n]));
  const validEdges = edges.filter(e => nodeMap.has(e.source) && nodeMap.has(e.target));
  
  const idToCompId = new Map(validNodes.map(n => [n.id, `${n.type || 'comp'}_${n.id.replace(/\./g, '_')}`]));

  const components: NetlistExportComponent[] = validNodes.map(n => ({
    id: idToCompId.get(n.id)!,
    type: (n.type || 'unknown').toUpperCase(),
    label: n.data.label || n.type || 'Unknown',
    ...(n.data.param !== undefined && { value: n.data.param }),
    x: Math.round(n.position.x),
    y: Math.round(n.position.y)
  }));

  const connections: NetlistExportConnection[] = validEdges.map(e => {
    const sourceComp = idToCompId.get(e.source)!;
    const targetComp = idToCompId.get(e.target)!;
    const fromPort = e.sourceHandle ? `${sourceComp}.${e.sourceHandle}` : `${sourceComp}.out`;
    const toPort = e.targetHandle ? `${targetComp}.${e.targetHandle}` : `${targetComp}.in`;
    return {
      from: fromPort,
      to: toPort
    };
  });

  return {
    circuit_name: circuitName,
    components,
    connections
  };
}

/** Canvas handle for a port. 'out' and 'in' stand for the one unnamed handle on that side. */
const portHandle = (port: string | undefined): string | null => (!port || port === 'out' || port === 'in' ? null : port);

/**
 * Add an imported netlist to a circuit.
 * @param circuit - Circuit on the canvas
 * @param payload - Netlist from parseNetlist
 * @param newId - Source of unused ids
 * @returns The circuit with the new parts and wires
 */
export function placeNetlist(circuit: ProjectState, payload: NetlistImportPayload, newId: () => string): ProjectState {
  const idByKey = new Map(payload.nodes.map(({ key }) => [key, newId()]));
  const nodes = payload.nodes.map(
    ({ key, type, label, value, x, y }): DigiNode => ({
      id: idByKey.get(key)!,
      type,
      position: { x, y },
      data: { value: 0, ...ANALOG_DEFAULT_DATA[type], label, ...(value !== undefined && { param: value }) },
    })
  );
  const edges = payload.edges.map(
    ({ sourceKey, targetKey, sourceHandle, targetHandle }): DigiEdge => ({
      id: `w${newId()}`,
      source: idByKey.get(sourceKey)!,
      sourceHandle,
      target: idByKey.get(targetKey)!,
      targetHandle,
    })
  );
  return { nodes: unifySupplies(circuit.nodes.concat(nodes)), edges: circuit.edges.concat(edges) };
}

export function parseNetlist(raw: unknown): NetlistParseResult {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ['netlist must be a JSON object'] };
  }
  const doc = raw as Record<string, unknown>;

  const circuitName = typeof doc.circuit_name === 'string' && doc.circuit_name.trim()
    ? doc.circuit_name.trim() : null;
  if (!circuitName) {
    errors.push("'circuit_name' must be a non-empty string");
  }
  if (!Array.isArray(doc.components)) {
    errors.push("'components' must be an array");
  }
  if (!Array.isArray(doc.connections)) {
    errors.push("'connections' must be an array");
  }

  if (errors.length > 0) return { ok: false, errors };

  const parsedNodes: NetlistImportNode[] = [];
  const parsedEdges: NetlistImportEdge[] = [];
  
  const compIdMap = new Map<string, NetlistImportNode>();
  const connectionsList = doc.connections as unknown[];

  let layerCount = 0;
  
  (doc.components as unknown[]).forEach((entry, i) => {
    if (typeof entry !== 'object' || entry === null) {
      errors.push(`component #${i + 1} must be an object`);
      return;
    }
    const c = entry as NetlistExportComponent;
    if (!c.id || typeof c.id !== 'string') {
      errors.push(`component #${i + 1} is missing a string 'id'`);
      return;
    }
    if (compIdMap.has(c.id)) {
      errors.push(`duplicate component id '${c.id}'`);
      return;
    }
    
    const nodeType = TYPE_BY_NAME.get(String(c.type).toUpperCase());
    if (!nodeType) {
      errors.push(`component '${c.id}' has the unknown type '${c.type}'`);
      return;
    }
    const node: NetlistImportNode = {
      key: `comp:${c.id}`,
      type: nodeType,
      label: c.label || nodeType,
      ...(typeof c.value === 'number' && Number.isFinite(c.value) && { value: c.value }),
      x: typeof c.x === 'number' ? c.x : (layerCount % 5) * LAYER_X,
      y: typeof c.y === 'number' ? c.y : Math.floor(layerCount / 5) * ROW_Y
    };
    layerCount++;
    compIdMap.set(c.id, node);
    parsedNodes.push(node);
  });

  connectionsList.forEach((entry, i) => {
    if (typeof entry !== 'object' || entry === null) {
      errors.push(`connection #${i + 1} must be an object`);
      return;
    }
    const conn = entry as NetlistExportConnection;
    if (!conn.from || typeof conn.from !== 'string') {
      errors.push(`connection #${i + 1} is missing a string 'from'`);
      return;
    }
    if (!conn.to || typeof conn.to !== 'string') {
      errors.push(`connection #${i + 1} is missing a string 'to'`);
      return;
    }
    
    const [fromCompId, fromHandle] = conn.from.split('.');
    const [toCompId, toHandle] = conn.to.split('.');

    if (!compIdMap.has(fromCompId)) {
      errors.push(`connection from unknown component '${fromCompId}'`);
      return;
    }
    if (!compIdMap.has(toCompId)) {
      errors.push(`connection to unknown component '${toCompId}'`);
      return;
    }

    parsedEdges.push({
      sourceKey: `comp:${fromCompId}`,
      targetKey: `comp:${toCompId}`,
      sourceHandle: portHandle(fromHandle),
      targetHandle: portHandle(toHandle),
    });
  });

  if (errors.length > 0) return { ok: false, errors };
  
  return {
    ok: true,
    circuitName: circuitName!,
    nodes: parsedNodes,
    edges: parsedEdges
  };
}
