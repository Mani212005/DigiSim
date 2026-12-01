/**
 * @file circuitImport.ts
 * @description Converts schematic symbol detections and traced nets to canvas instances and wires.
 */

import type {
  CircuitComponent,
  CircuitExportJSON,
  CircuitNodeType,
  CustomComponentDefinition,
  DetectionRow,
  DigiEdge,
  DigiNode,
  GeneratedCircuit,
  ImportSymbol,
  ImportTerminal,
} from '../../types';
import { ANALOG_DEFAULT_DATA } from '../analogDefaults';

export const REVIEW_CONFIDENCE = 0.95;

/** Canvas terminals keyed by their names in the detector contract. */
export const IMPORT_SYMBOLS: Record<CircuitNodeType, ImportSymbol> = {
  nmos: { label: 'NMOS', analog: ['d', 'g', 's', 'b'] },
  pmos: { label: 'PMOS', analog: ['d', 'g', 's', 'b'] },
  vsource: { label: 'VDD', analog: ['pos', 'neg'] },
  ground: { label: 'GND', analog: ['gnd'] },
  input: { label: 'Input', outputs: ['out'] },
  output: { label: 'Output', inputs: ['a'] },
  andGate: { label: 'AND', cell: 'std-and', inputs: ['a', 'b'], outputs: ['out'] },
  orGate: { label: 'OR', cell: 'std-or', inputs: ['a', 'b'], outputs: ['out'] },
  notGate: { label: 'NOT', cell: 'std-not', inputs: ['a'], outputs: ['out'] },
  nandGate: { label: 'NAND', cell: 'std-nand', inputs: ['a', 'b'], outputs: ['out'] },
  norGate: { label: 'NOR', cell: 'std-nor', inputs: ['a', 'b'], outputs: ['out'] },
  xorGate: { label: 'XOR', cell: 'std-xor', inputs: ['a', 'b'], outputs: ['out'] },
  xnorGate: { label: 'XNOR', inputs: ['a', 'b'], outputs: ['out'] },
  resistor: { label: 'Resistor', analog: ['a', 'b'] },
  capacitor: { label: 'Capacitor', analog: ['a', 'b'] },
  inductor: { label: 'Inductor', analog: ['a', 'b'] },
  bjtNpn: { label: 'NPN transistor', analog: ['c', 'b', 'e'] },
  bjtPnp: { label: 'PNP transistor', analog: ['c', 'b', 'e'] },
  clockSource: { label: 'Clock', analog: ['out'] },
};

/**
 * Find a compatible seeded cell and its canvas pin ids, including legacy gate responses
 * without cell metadata. A user's deleted or incompatible cell falls back to the primitive.
 * @param component - Symbol as detected or corrected
 * @param library - Available cell definitions
 * @returns The cell mapping, if usable
 */
function resolveCell(component: CircuitComponent, library: CustomComponentDefinition[]) {
  const symbol = IMPORT_SYMBOLS[component.type];
  if (!symbol.cell) return undefined;

  const definition = library.find(({ id }) => id === (component.library_cell?.id ?? symbol.cell));
  if (!definition) return undefined;

  const inputPins = definition.pins.filter(({ type }) => type === 'INPUT');
  const outputPins = definition.pins.filter(({ type }) => type === 'OUTPUT');
  const mapping = component.library_cell?.pins;
  const inputs = symbol.inputs ?? [];
  const outputs = symbol.outputs ?? [];
  if (inputPins.length !== inputs.length || outputPins.length !== outputs.length) return undefined;

  const pins = {
    ...Object.fromEntries(inputs.map((pin, index) => [pin, mapping?.[pin] ?? inputPins[index].id])),
    ...Object.fromEntries(outputs.map((pin, index) => [pin, mapping?.[pin] ?? outputPins[index].id])),
  };
  if (
    new Set(Object.values(pins)).size !== inputs.length + outputs.length ||
    !inputs.every((pin) => inputPins.some(({ id }) => id === pins[pin])) ||
    !outputs.every((pin) => outputPins.some(({ id }) => id === pins[pin]))
  ) return undefined;

  return { id: definition.id, pins };
}

/**
 * Check whether two symbol types share detector terminal semantics.
 * @param original - Detected symbol type
 * @param replacement - Chosen symbol type
 * @returns Whether the overlapping terminals can keep their traced nets
 */
function canKeepPins(original: CircuitNodeType, replacement: CircuitNodeType): boolean {
  if (original === replacement) return true;
  const before = IMPORT_SYMBOLS[original];
  const after = IMPORT_SYMBOLS[replacement];
  if (!before) return false;
  return Boolean(
    (before.inputs && before.outputs && after.inputs && after.outputs) ||
    (before.analog && after.analog &&
      before.analog.length === after.analog.length && before.analog.every((pin) => after.analog?.includes(pin))),
  );
}

/**
 * Build canvas nodes and wires from a detection response. Net membership keeps branches
 * joined when a review drops a symbol that happened to be the exported edge root.
 * @param payload - API export or a legacy gate-only result
 * @param nextId - Allocates a fresh canvas id
 * @param library - Available seeded cells
 * @param review - Optional keep and type selections
 * @returns Nodes and edges ready to append to the canvas
 */
export function buildDetectedCircuit(
  payload: CircuitExportJSON,
  nextId: () => string,
  library: CustomComponentDefinition[],
  review: DetectionRow[] = [],
): GeneratedCircuit {
  const choices = new Map(review.map((row) => [row.id, row]));
  const terminals = new Map<string, ImportTerminal>();
  const nodes = new Map<string, DigiNode>();
  const edges: DigiEdge[] = [];

  for (const detected of payload.components) {
    const choice = choices.get(detected.id);
    if (choice?.keep === false) continue;
    const type = choice?.type ?? detected.type;
    if (!Object.prototype.hasOwnProperty.call(IMPORT_SYMBOLS, type)) continue;

    const symbol = IMPORT_SYMBOLS[type];
    const corrected = type !== detected.type;
    const cell = resolveCell(
      corrected ? { ...detected, type, library_cell: null } : detected,
      library,
    );
    const id = nextId();
    const node: DigiNode = {
      id,
      type: cell ? 'customComponent' : type,
      position: { x: detected.x, y: detected.y },
      data: {
        ...(!cell && ANALOG_DEFAULT_DATA[type]),
        label: corrected ? symbol.label : detected.label,
        value: cell ? {} : 0,
        detectionConfidence: detected.confidence,
        ...(cell && { subcircuitRef: cell.id }),
      },
    };
    nodes.set(detected.id, node);
    if (!canKeepPins(detected.type, type)) continue;

    for (const pin of symbol.analog ?? []) {
      const handle = type === 'clockSource' ? 'clk' : pin;
      terminals.set(`${detected.id}:${pin}`, {
        node,
        pin,
        sourceHandle: `s:${handle}`,
        targetHandle: `t:${handle}`,
      });
    }
    for (const pin of symbol.inputs ?? []) {
      terminals.set(`${detected.id}:${pin}`, {
        node,
        pin,
        targetHandle: cell ? `t:${cell.pins[pin]}` : type === 'output' ? null : pin,
      });
    }
    for (const pin of symbol.outputs ?? []) {
      terminals.set(`${detected.id}:${pin}`, {
        node,
        pin,
        sourceHandle: cell ? `s:${cell.pins[pin]}` : null,
      });
    }
  }

  /**
   * Join two terminals using their actual rendered source and target handles.
   * @param source - Terminal on the source side of the ReactFlow edge
   * @param target - Terminal on the target side of the ReactFlow edge
   */
  const connect = (source: ImportTerminal, target: ImportTerminal): void => {
    if (source.sourceHandle === undefined || target.targetHandle === undefined) return;
    const { id: sourceId } = source.node;
    const { id: targetId } = target.node;
    edges.push({
      id: `detected-${sourceId}-${edges.length}`,
      source: sourceId,
      sourceHandle: source.sourceHandle,
      target: targetId,
      targetHandle: target.targetHandle,
    });
    for (const terminal of [source, target]) {
      if (terminal.pin === 'b' && (terminal.node.type === 'nmos' || terminal.node.type === 'pmos')) {
        terminal.node.data.autoBulk = false;
      }
    }
  };

  // Schema 2 carries undirected pin membership. Gate-only responses carry directed connections.
  if (payload.schema_version === 2) {
    for (const net of payload.nets) {
      const members = net.pins.flatMap((key) => {
        const terminal = terminals.get(key);
        return terminal ? [terminal] : [];
      });
      const driver = members.find((pin) => pin.sourceHandle !== undefined && pin.targetHandle === undefined);
      const bidirectional = members.filter((pin) => pin.sourceHandle !== undefined && pin.targetHandle !== undefined);
      const rail = bidirectional.find(({ node }) => node.type === 'vsource' || node.type === 'ground');
      const hub = rail ?? bidirectional[0];
      const root = driver ?? hub;
      if (!root) continue;
      for (const member of members) {
        if (member === root) continue;
        if (member.targetHandle !== undefined) {
          connect(root, member);
        } else if (hub) {
          connect(member, hub);
        }
      }
    }
  } else {
    for (const { from, to, toPort } of payload.connections) {
      const source = terminals.get(`${from}:out`);
      const target = terminals.get(`${to}:${toPort ?? 'a'}`);
      if (source && target) connect(source, target);
    }
  }

  return { nodes: Array.from(nodes.values()), edges };
}
