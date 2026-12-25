/**
 * @file elements.ts
 * @description What the user's own elements are made of: which part inside belongs to a pin, whether
 * an element is plain logic, and how to replace elements by their contents for the solvers and
 * netlists that only know real parts.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode, ElementPin, ProjectState } from '../../types';
import { JUNCTION, isJunction, terminalOf } from '../wiring/pins';
import { isSupply, supplyName, unifySupplies } from '../wiring/supplies';
import { findElement, perLibrary } from './personalLibrary';

/** Node type of an element on the canvas. */
export const ELEMENT = 'customComponent';
/** Node type of a pin that both drives and listens, as seen inside an element. */
export const PORT = 'port';

/** Symbols that stand for a connection to the world outside, and so can be a pin. */
const TERMINAL_TYPES: ReadonlySet<string> = new Set(['input', 'output', 'vdd', 'ground', PORT]);
/** Parts that the logic solvers understand. */
const LOGIC_TYPES: ReadonlySet<string> = new Set([
  ...['input', 'output', 'vdd', 'vsource', 'ground', 'nmos', 'pmos', 'clock', 'clockSource', JUNCTION],
  ...['notGate', 'andGate', 'orGate', 'nandGate', 'norGate', 'xorGate', 'xnorGate'],
]);

export const isTerminal = (node: Pick<DigiNode, 'type'>): boolean => TERMINAL_TYPES.has(node.type ?? '');

/** Definition behind a placed element. */
export const definitionOf = (node: DigiNode): CustomComponentDefinition | undefined =>
  node.type === ELEMENT ? findElement(node.data.subcircuitRef) : undefined;

/** What to call a part: an element goes by the name it has in the library now. */
export const partName = (node: DigiNode): string => definitionOf(node)?.name ?? node.data.label;

/**
 * Find the symbol inside an element that a pin stands for. Older elements name it by label.
 * @param element - Definition
 * @param pinId - Pin id
 * @returns The symbol, or undefined
 */
export const pinNode = ({ subcircuit }: CustomComponentDefinition, pinId: string): DigiNode | undefined =>
  subcircuit.nodes.find((node) => isTerminal(node) && node.id === pinId) ??
  subcircuit.nodes.find((node) => isTerminal(node) && node.data.label === pinId);

/** Whether two symbols inside one element are the same net without a wire: grounds, and supplies of one name. */
const isSameRail = (a: DigiNode, b: DigiNode): boolean =>
  (a.type === 'ground' && b.type === 'ground') || (isSupply(a) && isSupply(b) && supplyName(a) === supplyName(b));

/**
 * The symbols inside that a wire on a pin reaches.
 * @param element - Definition
 * @param pinId - Pin id
 * @returns The pin's own symbol first, then others on the same rail
 */
export function pinNodes(element: CustomComponentDefinition, pinId: string): DigiNode[] {
  const own = pinNode(element, pinId);
  return own ? [own, ...element.subcircuit.nodes.filter((node) => node !== own && isSameRail(own, node))] : [];
}

/**
 * Whether an element is digital through and through, so the logic solver can run it as a unit and
 * remember its state. Others have to be opened up.
 */
export const isLogic: (element: CustomComponentDefinition) => boolean = perLibrary(
  ({ pins, subcircuit }) =>
    pins.every(({ type }) => type !== 'BIDIRECTIONAL') &&
    subcircuit.nodes.every((node) => {
      const inner = definitionOf(node);
      return inner ? isLogic(inner) : LOGIC_TYPES.has(node.type ?? '');
    }),
  false
);

/**
 * All elements that some parts are built from, directly or inside each other.
 * @param nodes - Parts
 * @returns Each definition once
 */
export function elementsIn(nodes: DigiNode[]): CustomComponentDefinition[] {
  const found = new Map<string, CustomComponentDefinition>();
  const visit = (parts: DigiNode[]): void => {
    for (const part of parts) {
      const element = definitionOf(part);
      if (!element || found.has(element.id)) continue;
      found.set(element.id, element);
      visit(element.subcircuit.nodes);
    }
  };
  visit(nodes);
  return Array.from(found.values());
}

/** A circuit whose elements were replaced by their contents. */
export interface OpenedCircuit extends ProjectState {
  /** The canvas element that each part came out of. */
  ownerOf: Map<string, string>;
}

/** Id of a part, or of a pin's connection point, that came out of an element. */
export const innerId = (elementId: string, id: string): string => `${elementId}.${id}`;

/**
 * Replace elements by their contents. A pin becomes a connection point, `innerId(element, pin)`.
 * A supply or ground pin without a wire keeps its own symbol inside.
 * @param circuit - Circuit with elements
 * @param wanted - Which elements to open
 * @param inside - Ids of the elements around this circuit, to stop at one that contains itself
 * @returns The circuit, untouched when there is nothing to open
 */
export function openElements(
  circuit: ProjectState,
  wanted: (element: CustomComponentDefinition) => boolean = () => true,
  inside: string[] = []
): OpenedCircuit {
  const ownerOf = new Map<string, string>();
  const opened = new Map<string, CustomComponentDefinition>();
  for (const node of circuit.nodes) {
    const element = definitionOf(node);
    if (element && !inside.includes(element.id) && wanted(element)) opened.set(node.id, element);
  }
  if (opened.size === 0) return { ...circuit, ownerOf };

  const point = (id: string): DigiNode => ({ id, type: JUNCTION, position: { x: 0, y: 0 }, data: { label: '' } });
  /** Move the ends of a wire that sit on something that became a connection point. */
  const moveEnds = (edge: DigiEdge, pointAt: (id: string, handle: string | null | undefined) => string | undefined): DigiEdge => {
    const source = pointAt(edge.source, edge.sourceHandle);
    const target = pointAt(edge.target, edge.targetHandle);
    return {
      ...edge,
      ...(source !== undefined && { source, sourceHandle: 's:dot' }),
      ...(target !== undefined && { target, targetHandle: 't:dot' }),
    };
  };

  const nodes = circuit.nodes.filter(({ id }) => !opened.has(id));
  const wiredPins = new Set<string>();
  const edges = circuit.edges.map((edge) =>
    moveEnds(edge, (id, handle) => {
      if (!opened.has(id)) return undefined;
      const pin = innerId(id, terminalOf(handle));
      wiredPins.add(pin);
      return pin;
    })
  );

  for (const instance of circuit.nodes) {
    const element = opened.get(instance.id);
    if (!element) continue;
    const contents = openElements(element.subcircuit, wanted, [...inside, element.id]);
    const idOf = (id: string): string => innerId(instance.id, id);
    /** Symbols that give way to the pin's connection point. */
    const points = new Map<string, string>();
    for (const { id: pinId } of element.pins) {
      const pin = idOf(pinId);
      const isWired = wiredPins.has(pin);
      nodes.push(point(pin));
      ownerOf.set(pin, instance.id);
      for (const symbol of pinNodes(element, pinId)) {
        const isRail = isSupply(symbol) || symbol.type === 'ground';
        if (isWired || !isRail) points.set(symbol.id, pin);
      }
    }
    for (const node of contents.nodes) {
      if (points.has(node.id)) continue;
      nodes.push({ ...node, id: idOf(node.id), data: { ...node.data, label: isJunction(node) ? '' : `${element.name}.${node.data.label}` } });
      ownerOf.set(idOf(node.id), instance.id);
    }
    for (const edge of contents.edges) {
      const moved = moveEnds(edge, (id) => points.get(id));
      edges.push({
        ...moved,
        id: idOf(edge.id),
        source: points.get(edge.source) ?? idOf(edge.source),
        target: points.get(edge.target) ?? idOf(edge.target),
      });
    }
  }
  return { nodes, edges, ownerOf };
}

/**
 * Bring the pins in line with an element's edited contents: a pin whose symbol is gone goes too, and
 * a new Input or Output becomes a pin.
 * @param element - Definition before the edit
 * @param subcircuit - New contents
 * @returns The changed definition
 */
export function withContents(element: CustomComponentDefinition, subcircuit: ProjectState): CustomComponentDefinition {
  const next = { ...element, subcircuit, updatedAt: new Date().toISOString() };
  const kept = element.pins.filter(({ id }) => pinNode(next, id));
  const known = new Set(kept.map(({ id }) => pinNode(next, id)!.id));
  // An Input that was deliberately kept inside when combining stays inside.
  const before = new Set(element.subcircuit.nodes.map(({ id }) => id));
  const added = subcircuit.nodes
    .filter(({ id, type }) => (type === 'input' || type === 'output') && !known.has(id) && !before.has(id))
    .map(
      ({ id, type, data }): ElementPin => ({
        id,
        label: data.label,
        type: type === 'input' ? 'INPUT' : 'OUTPUT',
        side: type === 'input' ? 'LEFT' : 'RIGHT',
      })
    );
  return { ...next, pins: [...kept, ...added] };
}

/**
 * Remove wires to pins that an element no longer has.
 * @param circuit - Circuit with elements
 * @returns The circuit, the same one when every wire still fits
 */
export function dropLostWires(circuit: ProjectState): ProjectState {
  const byId = new Map(circuit.nodes.map((node) => [node.id, node]));
  const fits = (id: string, handle: string | null | undefined): boolean => {
    const node = byId.get(id);
    const element = node && definitionOf(node);
    return !element || element.pins.some((pin) => pin.id === terminalOf(handle));
  };
  const edges = circuit.edges.filter(
    ({ source, sourceHandle, target, targetHandle }) => fits(source, sourceHandle) && fits(target, targetHandle)
  );
  return edges.length === circuit.edges.length ? circuit : { ...circuit, edges };
}

/** Elements opened up to the last part, with one voltage per supply name; the canvas's own symbols decide. */
export function openAll(circuit: ProjectState): OpenedCircuit {
  const opened = openElements(circuit);
  return opened.ownerOf.size === 0 ? opened : { ...opened, nodes: unifySupplies(opened.nodes) };
}
