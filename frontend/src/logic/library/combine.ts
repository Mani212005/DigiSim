/**
 * @file combine.ts
 * @description Turns selected parts into one element. Everything the selection is connected to
 * becomes a pin: the Input, Output, VDD and GND symbols in it, and every wire that leaves it. The
 * element takes the parts' place and those symbols stay, wired to its pins, so the circuit around
 * it goes on working. First make the element and store it, then put it in the parts' place.
 */

import type { CustomComponentDefinition, DigiEdge, DigiNode, ElementPin, ElementShape, ProjectState } from '../../types';
import { connect, healWires } from '../wiring/editWires';
import type { Attachment, NewId } from '../wiring/editWires';
import { findNets, pinsOf } from '../wiring/nets';
import type { Net } from '../wiring/nets';
import { isJunction, pinRole, terminalOf } from '../wiring/pins';
import type { Pin } from '../wiring/pins';
import { isSupply, supplyName } from '../wiring/supplies';
import { ELEMENT, PORT, isTerminal } from './elements';
import { elementSize, pinPosition } from './elementSymbol';

/** What the user decides about a new element. */
export interface ElementDesign {
  name: string;
  pins: ElementPin[];
  shape: ElementShape;
}

/** A pin that the selection asks for. */
export interface PinProposal extends ElementPin {
  /** False when a wire leaves here, so the pin cannot be left out. */
  isOptional: boolean;
}

/** A pin with what it is on both sides of the element's edge. */
interface Crossing {
  pin: ElementPin;
  /** The symbol inside that stands for the pin. */
  symbol: DigiNode;
  /** Whether the symbol was added for a cut wire, and so has no place yet. */
  isNew: boolean;
  /** Symbols in the selection on the same net, or the same rail. */
  own: DigiNode[];
  /** Input, Output, VDD or GND symbol that gave the pin its name, in the selection or outside. */
  named?: DigiNode;
  nets: Net[];
  isCut: boolean;
}

/** How the selection divides the circuit. */
interface Division {
  /** Ids of the parts and junctions that move into the element. */
  inside: Set<string>;
  /** Ids of the selected Input, Output, VDD and GND symbols that are wired to those parts. */
  symbols: Set<string>;
  crossings: Crossing[];
}

/** Usual size of a part on the canvas, to find the middle of some parts. */
const PART_WIDTH = 70;
const PART_HEIGHT = 60;
/** Gap between the parts and a symbol that is added for a cut wire. */
const SYMBOL_GAP = 120;

/** Whether a terminal only reads its net: an input, or the gate or bulk of a transistor. */
const listens = (node: DigiNode, pin: Pin): boolean =>
  pinRole(node, pin) === 'in' ||
  ((node.type === 'nmos' || node.type === 'pmos') && ['g', 'b'].includes(terminalOf(pin.handle)));

const isChannel = (node: DigiNode): boolean => node.type === 'nmos' || node.type === 'pmos';
/** Which symbol on a net names its pin: the lowest first. */
const RANK = ['ground', 'vdd', 'input', PORT, 'output'];
const isRail = (node: DigiNode): boolean => isSupply(node) || node.type === 'ground' || node.type === 'vsource';

/**
 * Work out which way the signal goes over a cut wire.
 * @param within - Terminals on the wire that move into the element
 * @param beyond - Terminals on the wire that stay outside
 * @param byId - Parts by id
 * @returns The kind of pin
 */
function directionOf(within: Pin[], beyond: Pin[], byId: Map<string, DigiNode>): ElementPin['type'] {
  const nodeOf = (pin: Pin): DigiNode => byId.get(pin.nodeId)!;
  const drives = (pin: Pin): boolean => pinRole(nodeOf(pin), pin) === 'out';
  const reads = (pin: Pin): boolean => listens(nodeOf(pin), pin);
  if (within.some(drives)) return beyond.some(drives) ? 'BIDIRECTIONAL' : 'OUTPUT';
  if (within.every(reads)) return 'INPUT';
  if (beyond.some((pin) => drives(pin) || isRail(nodeOf(pin)))) return 'INPUT';
  const isTransistorOutput = within.every((pin) => reads(pin) || isChannel(nodeOf(pin))) && beyond.every(reads);
  return isTransistorOutput ? 'OUTPUT' : 'BIDIRECTIONAL';
}

const SIDE_OF_TYPE: Record<ElementPin['type'], ElementPin['side']> = { INPUT: 'LEFT', OUTPUT: 'RIGHT', BIDIRECTIONAL: 'LEFT' };
const NAME_OF_TYPE: Record<ElementPin['type'], string> = { INPUT: 'IN', OUTPUT: 'OUT', BIDIRECTIONAL: 'IO' };
const SYMBOL_OF_TYPE: Record<ElementPin['type'], string> = { INPUT: 'input', OUTPUT: 'output', BIDIRECTIONAL: PORT };

/** The pin that a symbol asks for. */
function pinFor(symbol: DigiNode, id: string): ElementPin {
  const label = symbol.data.label.trim();
  if (symbol.type === 'ground') return { id, label: 'GND', type: 'INPUT', side: 'BOTTOM' };
  if (isSupply(symbol)) return { id, label: label || 'VDD', type: 'INPUT', side: 'TOP' };
  const type = symbol.type === 'output' ? 'OUTPUT' : symbol.type === PORT ? 'BIDIRECTIONAL' : 'INPUT';
  return { id, label: label || NAME_OF_TYPE[type], type, side: SIDE_OF_TYPE[type] };
}

/**
 * Divide the circuit into what moves into the element, what stays, and what crosses the edge.
 * @param circuit - Circuit on the canvas
 * @param ids - Selected parts
 * @returns The division; without parts inside there is nothing to combine
 */
function divide({ nodes, edges }: ProjectState, ids: ReadonlySet<string>): Division {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const chosen = nodes.filter((node) => ids.has(node.id) && !isJunction(node));
  const terminals = new Set(chosen.filter(isTerminal).map(({ id }) => id));
  const parts = new Set(chosen.filter((node) => !isTerminal(node)).map(({ id }) => id));
  const inside = new Set(parts);

  // A dot moves along when it was selected, or when most of its wires go inside anyway.
  const dots = nodes.filter(isJunction);
  for (let grew = true; grew; ) {
    grew = false;
    for (const { id } of dots) {
      if (inside.has(id)) continue;
      const around = edges.filter(({ source, target }) => source === id || target === id);
      const within = around.filter(({ source, target }) => {
        const other = source === id ? target : source;
        return inside.has(other) || terminals.has(other);
      });
      if (within.length < 2 || !around.some(({ source, target }) => inside.has(source) || inside.has(target))) continue;
      inside.add(id);
      grew = true;
    }
  }

  const symbols = new Set<string>();
  const crossings = new Map<string, Crossing>();
  for (const net of findNets(nodes, edges)) {
    const within = net.pins.filter(({ nodeId }) => parts.has(nodeId));
    if (within.length === 0) continue;
    const nodesOn = (pins: Pin[]): DigiNode[] => pins.map(({ nodeId }) => byId.get(nodeId)!);
    const own = nodesOn(net.pins.filter(({ nodeId }) => terminals.has(nodeId))).sort(
      (a, b) => RANK.indexOf(a.type!) - RANK.indexOf(b.type!)
    );
    const beyond = net.pins.filter(({ nodeId }) => !parts.has(nodeId) && !terminals.has(nodeId));
    if (own.length === 0 && beyond.length === 0) continue;
    for (const { id } of own) symbols.add(id);

    const type = directionOf(within, beyond, byId);
    // An Output on a wire that is driven from outside only watches it, so it cannot be the pin.
    const symbol = own[0]?.type === 'output' && beyond.length > 0 && type !== 'OUTPUT' ? undefined : own[0];
    // A rail or a named terminal outside gives a cut wire its name.
    const named = symbol ?? own[0] ?? nodesOn(beyond).find(isTerminal);
    const id = symbol?.id ?? `p${crossings.size + 1}`;
    const key = named?.type === 'ground' ? 'ground' : named && isSupply(named) ? `supply ${supplyName(named)}` : id;
    const known = crossings.get(key);
    if (known) {
      known.nets.push(net);
      known.own.push(...own);
      known.isCut ||= beyond.length > 0;
      continue;
    }
    const isModel = symbol !== undefined || (named !== undefined && isRail(named) && named.type !== 'vsource');
    const label = named?.data.label.trim() || NAME_OF_TYPE[type];
    crossings.set(key, {
      pin: isModel ? pinFor(named!, id) : { id, label, type, side: SIDE_OF_TYPE[type] },
      symbol: isModel ? { ...named!, id } : { id, type: SYMBOL_OF_TYPE[type], position: { x: 0, y: 0 }, data: { label, value: 0 } },
      isNew: symbol === undefined,
      own,
      named,
      nets: [net],
      isCut: beyond.length > 0,
    });
  }

  // Two pins never carry the same name.
  const used = new Set<string>();
  for (const { pin } of Array.from(crossings.values())) {
    let label = pin.label;
    for (let n = 2; used.has(label); n++) label = `${pin.label}${n}`;
    used.add(label);
    pin.label = label;
  }
  return { inside, symbols, crossings: Array.from(crossings.values()) };
}

/**
 * Propose the pins for a selection.
 * @param circuit - Circuit on the canvas
 * @param ids - Selected parts
 * @returns The pins, or null when the selection holds nothing but terminals
 */
export function proposePins(circuit: ProjectState, ids: ReadonlySet<string>): PinProposal[] | null {
  const { inside, crossings } = divide(circuit, ids);
  if (inside.size === 0) return null;
  return crossings.map(({ pin, isCut }) => ({ ...pin, isOptional: !isCut }));
}

/** The end of a wire at a symbol's or an element's pin, to connect to. */
const at = (nodeId: string, handle: string | null, type: Pin['type']): Attachment => ({ nodeId, handle, type, x: 0, y: 0 });

/** Where a wire attaches to a terminal symbol. */
function endOf({ id, type }: DigiNode): Attachment {
  if (type === 'input') return at(id, null, 'source');
  if (type === 'output') return at(id, null, 'target');
  return at(id, type === 'ground' ? 's:gnd' : `s:${type}`, 'source');
}

/** Where a wire attaches to an element's pin. */
const pinEnd = (elementId: string, { id, type }: ElementPin): Attachment =>
  type === 'INPUT' ? at(elementId, `t:${id}`, 'target') : at(elementId, `s:${id}`, 'source');

/** Box around the middle of some parts. */
function boxOf(nodes: DigiNode[]): { left: number; right: number; top: number; bottom: number } {
  const xs = nodes.map(({ position }) => position.x);
  const ys = nodes.map(({ position }) => position.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

/**
 * Put the symbols that were added for cut wires around the parts, each beside what it is wired to.
 * @param crossings - Pins of the element
 * @param parts - Parts and dots inside
 */
function placeSymbols(crossings: Crossing[], parts: DigiNode[]): void {
  const box = boxOf(parts);
  const byId = new Map(parts.map((part) => [part.id, part]));
  const isUpright = ({ pin }: Crossing): boolean => pin.side === 'LEFT' || pin.side === 'RIGHT';
  /** Middle of what the pin is wired to inside, along its side. A dot is where the wire is. */
  const middle = (crossing: Crossing): number => {
    const dots = crossing.nets.flatMap(({ junctions }) => junctions).filter((id) => byId.has(id));
    const wired = dots.length > 0 ? dots : crossing.nets.flatMap(({ pins }) => pins.map(({ nodeId }) => nodeId)).filter((id) => byId.has(id));
    const places = wired.map((id) => byId.get(id)!.position[isUpright(crossing) ? 'y' : 'x'] - (dots.length > 0 ? PART_HEIGHT / 2 : 0));
    return places.reduce((sum, place) => sum + place, 0) / places.length;
  };
  /** Where the next symbol on each side may begin. */
  const free: Partial<Record<ElementPin['side'], number>> = {};
  const added = crossings.filter(({ isNew }) => isNew).map((crossing) => ({ ...crossing, middle: middle(crossing) }));
  for (const { pin, symbol, middle: wanted } of added.sort((a, b) => a.middle - b.middle)) {
    const along = Math.max(wanted, free[pin.side] ?? -Infinity);
    free[pin.side] = along + PART_WIDTH + 10;
    symbol.position = {
      LEFT: { x: box.left - SYMBOL_GAP * 1.5, y: along },
      RIGHT: { x: box.right + SYMBOL_GAP * 1.5, y: along },
      TOP: { x: along, y: box.top - SYMBOL_GAP },
      BOTTOM: { x: along, y: box.bottom + SYMBOL_GAP },
    }[pin.side];
  }
}

/**
 * Make an element out of the selected parts. The circuit itself does not change.
 * @param circuit - Circuit on the canvas
 * @param ids - Selected parts
 * @param design - Name, pins in their order, and shape. An optional pin that is left out stays inside.
 * @param newId - Source of unused ids
 * @returns The element, to be stored in the library
 */
export function makeElement(
  circuit: ProjectState,
  ids: ReadonlySet<string>,
  { name, pins, shape }: ElementDesign,
  newId: NewId
): CustomComponentDefinition {
  const { inside, symbols, crossings: all } = divide(circuit, ids);
  const crossings = all.filter(({ pin }) => pins.some(({ id }) => id === pin.id));
  for (const crossing of crossings) crossing.pin = pins.find(({ id }) => id === crossing.pin.id)!;
  placeSymbols(
    crossings,
    circuit.nodes.filter(({ id }) => inside.has(id))
  );

  const isWithin = (id: string): boolean => inside.has(id) || symbols.has(id);
  let contents: ProjectState = {
    nodes: circuit.nodes
      .filter(({ id }) => isWithin(id))
      .concat(crossings.filter(({ isNew }) => isNew).map(({ symbol }) => symbol))
      .map((node) => ({ ...node, selected: false, data: { ...node.data } })),
    edges: circuit.edges.filter(({ source, target }) => isWithin(source) && isWithin(target)),
  };
  for (const { symbol, nets, own } of crossings) {
    // The cut can leave a net in pieces. Each piece without a symbol for the pin gets a wire to it.
    const standsForPin = ({ nodeId }: Pin): boolean =>
      nodeId === symbol.id || (isRail(symbol) && own.some(({ id }) => id === nodeId));
    for (const piece of nets.flatMap((net) => piecesOf(net, isWithin))) {
      if (piece.some(standsForPin)) continue;
      contents = connect(contents, endOf(symbol), { ...piece[0], x: 0, y: 0 }, newId) ?? contents;
    }
  }

  const now = new Date().toISOString();
  return {
    id: `element_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    name,
    category: 'My Library',
    pins: pins.filter(({ id }) => crossings.some(({ pin }) => pin.id === id)),
    subcircuit: healWires(contents),
    symbolShape: shape,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Put an element in the place of the parts it was made from, with every wire still connected.
 * @param circuit - Circuit on the canvas
 * @param ids - The same parts as for makeElement
 * @param element - The element, already in the library
 * @param newId - Source of unused ids
 * @returns The new circuit, with the element selected
 */
export function replaceByElement(
  circuit: ProjectState,
  ids: ReadonlySet<string>,
  element: CustomComponentDefinition,
  newId: NewId
): ProjectState {
  const { inside, symbols, crossings: all } = divide(circuit, ids);
  const isWithin = (id: string): boolean => inside.has(id) || symbols.has(id);
  const crossings = all.flatMap((crossing) => {
    const pin = element.pins.find(({ id }) => id === crossing.pin.id);
    return pin ? [{ ...crossing, pin }] : [];
  });

  /** One symbol stays per rail, and all that something outside is wired to. */
  const stays = new Set(
    crossings.flatMap(({ own }) =>
      own
        .filter(
          (symbol, nth) =>
            nth === 0 ||
            !isRail(symbol) ||
            circuit.edges.some(({ source, target }) => (source === symbol.id && !isWithin(target)) || (target === symbol.id && !isWithin(source)))
        )
        .map(({ id }) => id)
    )
  );

  // In the middle of its parts, but level with the symbols on its pins, so that their wires run straight.
  const box = boxOf(circuit.nodes.filter(({ id }) => inside.has(id)));
  const { width, height } = elementSize(element);
  const position = { x: (box.left + box.right + PART_WIDTH - width) / 2, y: (box.top + box.bottom + PART_HEIGHT - height) / 2 };
  for (const { pin, named: symbol } of [...crossings].reverse()) {
    if (!symbol?.width || !symbol.height) continue;
    const at = pinPosition(element, pin);
    if (pin.side === 'TOP' || pin.side === 'BOTTOM') position.x = symbol.position.x + symbol.width / 2 - at.x;
    else position.y = symbol.position.y + symbol.height / 2 - at.y;
  }
  const placed: DigiNode = {
    id: newId(),
    type: ELEMENT,
    selected: true,
    position,
    data: { label: element.name, value: {}, subcircuitRef: element.id },
  };
  const nodes = circuit.nodes
    .filter(({ id }) => !isWithin(id) || stays.has(id))
    .map((node) => (node.selected ? { ...node, selected: false } : node))
    .concat(placed);
  const kept = new Set(nodes.map(({ id }) => id));
  let next: ProjectState = { nodes, edges: circuit.edges.filter(({ source, target }) => kept.has(source) && kept.has(target)) };

  const isJoined = (pin: ElementPin, nodeId: string): boolean =>
    findNets(next.nodes, next.edges).some(
      ({ pins }) =>
        pins.some((end) => end.nodeId === nodeId) &&
        pins.some((end) => end.nodeId === placed.id && terminalOf(end.handle) === pin.id)
    );
  for (const { pin, own, nets } of crossings) {
    const end = pinEnd(placed.id, pin);
    for (const edge of nets.flatMap((net) => net.edges)) {
      const ends = pinsOf(edge);
      const outer = ends.find(({ nodeId }) => !isWithin(nodeId));
      if (!outer || !ends.some(({ nodeId }) => inside.has(nodeId))) continue;
      next = connect(next, end, { ...outer, x: 0, y: 0 }, newId) ?? next;
    }
    for (const symbol of own) {
      if (!stays.has(symbol.id) || isJoined(pin, symbol.id)) continue;
      next = connect(next, end, endOf(symbol), newId) ?? next;
    }
  }
  return healWires(next);
}

/**
 * Find the pieces of a net that still hang together inside the element.
 * @param net - A net that is cut
 * @param isWithin - Whether a part moves into the element
 * @returns The terminals and dots of each piece, a dot first when there is one
 */
function piecesOf(net: Net, isWithin: (id: string) => boolean): Pin[][] {
  const keyOf = ({ nodeId, handle }: Pin): string => (net.junctions.includes(nodeId) ? nodeId : `${nodeId}/${terminalOf(handle)}`);
  const pieces: Map<string, Pin>[] = [];
  const add = (pins: Pin[]): void => {
    const touched = pieces.filter((piece) => pins.some((pin) => piece.has(keyOf(pin))));
    const merged = new Map([...touched.flatMap((piece) => Array.from(piece)), ...pins.map((pin): [string, Pin] => [keyOf(pin), pin])]);
    for (const piece of touched) pieces.splice(pieces.indexOf(piece), 1);
    pieces.push(merged);
  };
  for (const edge of net.edges as DigiEdge[]) {
    const ends = pinsOf(edge).filter(({ nodeId }) => isWithin(nodeId));
    if (ends.length > 0) add(ends);
  }
  const isDot = (pin: Pin): number => (net.junctions.includes(pin.nodeId) ? 0 : 1);
  return pieces.map((piece) => Array.from(piece.values()).sort((a, b) => isDot(a) - isDot(b)));
}
