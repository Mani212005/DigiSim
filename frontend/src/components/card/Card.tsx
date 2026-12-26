/**
 * @file Card.tsx
 * @description The card beside what is selected, with everything there is to know and do about it. It
 * stands where it hides the least and is joined to its part by a thin line. On a small screen it lies
 * above the command bar instead, and the circuit makes room for it.
 */

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getRectOfNodes, useReactFlow, useStore } from 'reactflow';
import { partName } from '../../logic/library/elements';
import { wireReader } from '../../logic/simulation/readings';
import { findNets } from '../../logic/wiring/nets';
import { isJunction } from '../../logic/wiring/pins';
import { wireCorners } from '../../logic/wiring/routeWire';
import type { DigiEdge, DigiNode, UpdateNodeData } from '../../types';
import { Icon } from '../../ui/Icon';
import type { IconName } from '../../ui/Icon';
import type { Alignment } from './align';
import { stateOfReading } from './describe';
import { PartCard } from './PartCard';
import { boxOfAll, placeCard, shortestLine, viewBeside } from './place';
import type { Box, Obstacle, Place } from './place';
import './card.css';

const WIDTH = 256;
/** Where nothing can be measured. */
const USUAL_HEIGHT = 230;
/** Up to this width of the canvas the card lies at the bottom, as on a phone. */
const NARROW = 700;
/** Free of the words at the top, and of the command bar and the zoom at the bottom. */
const EDGE = { top: 48, side: 16, bottom: 108 };
/** On a small screen: free of the words at the top, and between the circuit and the card. */
const CLEAR = { top: 48, side: 14, card: 16 };
/** From the foot of the canvas to the card on a small screen, as in card.css. */
const CARD_FOOT = 92;
const MOVE_MS = 200;
/** What a sheet takes from the right of the canvas, with a gap. */
const SHEET = 286;
/** Hiding one of these is worth this much. */
const WEIGHT = { part: 240, words: 100, wire: 30 };
/** In a circuit with more wires than this, wires are always hidden by something. */
const MOST_WIRES = 400;
const MOST_NAMES = 5;

const ALIGNMENTS: [Alignment, IconName, string][] = [
  ['column', 'alignColumn', 'Same column'],
  ['row', 'alignRow', 'Same row'],
  ['space', 'alignSpace', 'Even spacing'],
];

/** What is drawn, in the coordinates of the circuit. */
interface Drawn {
  /** Each part and its words, by id of the part. */
  words: Map<string, Box[]>;
  obstacles: Obstacle[];
}

const NOTHING: Drawn = { words: new Map(), obstacles: [] };

const boxOf = ({ position: { x, y }, width, height }: DigiNode): Box => ({ x, y, width: width ?? 0, height: height ?? 0 });

/** The words of the parts, measured where they stand. */
function wordsOf(nodes: DigiNode[], canvas: Element | null): Map<string, Box[]> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const words = new Map<string, Box[]>();
  for (const element of Array.from(canvas?.querySelectorAll<HTMLElement>('.react-flow__node') ?? [])) {
    const node = byId.get(element.dataset.id ?? '');
    const at = element.getBoundingClientRect();
    if (!node?.width || !at.width) continue;
    const scale = node.width / at.width;
    const boxes = Array.from(element.querySelectorAll('.part__words'), (each) => each.getBoundingClientRect())
      .filter(({ width, height }) => width > 0 && height > 0)
      .map(({ left, top, width, height }) => ({ x: node.position.x + (left - at.left) * scale, y: node.position.y + (top - at.top) * scale, width: width * scale, height: height * scale }));
    words.set(node.id, boxes);
  }
  return words;
}

/** The parts, their words and the wires. */
function lookAt(nodes: DigiNode[], canvas: Element | null): Drawn {
  const words = wordsOf(nodes, canvas);
  const parts = nodes.flatMap((node): Obstacle[] => {
    if (!node.width || !node.height || isJunction(node)) return [];
    return [{ ...boxOf(node), weight: WEIGHT.part }, ...(words.get(node.id) ?? []).map((box) => ({ ...box, weight: WEIGHT.words }))];
  });
  const paths = Array.from(canvas?.querySelectorAll('.react-flow__edge-path') ?? []);
  if (paths.length > MOST_WIRES) return { words, obstacles: parts };
  const wires = paths.flatMap((path) => {
    const corners = wireCorners(path.getAttribute('d') ?? '');
    return corners.slice(1).map((end, nth): Obstacle => {
      const start = corners[nth];
      return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y), weight: WEIGHT.wire };
    });
  });
  return { words, obstacles: [...parts, ...wires] };
}

/** The parts that are wired to these. */
function neighboursOf(chosen: DigiNode[], nodes: DigiNode[], edges: DigiEdge[]): DigiNode[] {
  const own = new Set(chosen.map(({ id }) => id));
  const near = new Set(findNets(nodes, edges).flatMap(({ pins }) => (pins.some(({ nodeId }) => own.has(nodeId)) ? pins.map(({ nodeId }) => nodeId) : [])));
  return nodes.filter(({ id }) => near.has(id) && !own.has(id));
}

/** What stands where, as one text, so that a level that changes does not move the card. */
const placesOf = (nodes: DigiNode[], edges: DigiEdge[]): string => `${nodes.map(({ position: { x, y }, width, height }) => `${x},${y},${width},${height}`).join(' ')} ${edges.length}`;

interface ManyPartsProps {
  parts: DigiNode[];
  onAlign?: (how: Alignment) => void;
  onCombine?: () => void;
}

/** More than one part. */
function ManyParts({ parts, onAlign, onCombine }: ManyPartsProps): React.ReactElement {
  const names = parts.map(partName);
  return (
    <>
      <h3>{`${parts.length} parts selected`}</h3>
      <p>{names.length > MOST_NAMES + 1 ? `${names.slice(0, MOST_NAMES).join(', ')} and ${names.length - MOST_NAMES} more` : names.join(', ')}</p>
      {onAlign && (
        <div className="card__align" role="group" aria-label="Line up">
          {ALIGNMENTS.map(([how, icon, words]) => (
            <button key={how} type="button" aria-label={words} title={words} disabled={how === 'space' && parts.length < 3} onClick={() => onAlign(how)}>
              <Icon name={icon} />
            </button>
          ))}
        </div>
      )}
      {onCombine && (
        <button type="button" className="card__main" onClick={onCombine}>
          <Icon name="combine" />
          Combine
        </button>
      )}
    </>
  );
}

/** Wires, or the dots that join them. */
function Wires({ count, wire, dot, nodes, edges }: { count: number; wire?: DigiEdge; dot?: DigiNode; nodes: DigiNode[]; edges: DigiEdge[] }): React.ReactElement {
  const words = useMemo(() => {
    const net = findNets(nodes, edges).find((one) => (wire ? one.edges.some(({ id }) => id === wire.id) : dot && one.junctions.includes(dot.id)));
    return net && stateOfReading(wireReader(nodes, edges)([...net.pins, ...net.junctions.map((nodeId) => ({ nodeId, handle: null }))]));
  }, [nodes, edges, wire, dot]);
  return (
    <>
      <h3>{count > 1 ? `${count} wires selected` : wire ? 'Wire' : 'Joint'}</h3>
      {count === 1 && words && (
        <p className="card__state">
          {words.why ? <><b>{`${words.state}.`}</b>{` ${words.why}.`}</> : <>Carries <b className={words.isHigh ? 'is-high' : undefined}>{words.state}</b></>}
        </p>
      )}
    </>
  );
}

export interface CardProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  selectedNodes: DigiNode[];
  updateNodeData: UpdateNodeData;
  /** The circuit may only be looked at: nothing here copies or deletes. */
  isReadOnly: boolean;
  /** A click on a wire is for the graph then. */
  isGraphOpen: boolean;
  /** Something lies on the right of the canvas. */
  isSheetOpen: boolean;
  onDuplicate: () => void;
  onDelete: () => void;
  onAlign: (how: Alignment) => void;
  onCombine?: () => void;
  /** For one part that has something inside. */
  onOpen?: () => void;
}

/**
 * The card of the selection.
 * @param props - The circuit, what is selected in it, and what can be done
 * @returns The card, or nothing without a selection and while something is dragged
 */
export function Card(props: CardProps): React.ReactElement | null {
  const { edges, selectedNodes, isGraphOpen, isSheetOpen } = props;
  const isSelecting = useStore(({ userSelectionActive }) => userSelectionActive);
  const canvasWidth = useStore(({ width }) => width);
  const wires = edges.filter(({ selected }) => selected);
  if (selectedNodes.length + wires.length === 0) return null;
  if (isSelecting || selectedNodes.some(({ dragging }) => dragging)) return null;
  if (isGraphOpen && (selectedNodes.length === 0 || canvasWidth <= NARROW)) return null;
  if (isSheetOpen && canvasWidth <= NARROW) return null;
  // Another selection is another card: it appears in its place and does not slide there over the parts.
  return <OpenCard key={[...selectedNodes, ...wires].map(({ id }) => id).join()} {...props} wires={wires} />;
}

function OpenCard({ nodes, edges, wires, selectedNodes, updateNodeData, isReadOnly, isSheetOpen, onDuplicate, onDelete, onAlign, onCombine, onOpen }: CardProps & { wires: DigiEdge[] }): React.ReactElement {
  const [panX, panY, zoom] = useStore(({ transform }) => transform);
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const card = useRef<HTMLElement>(null);
  const [cardHeight, setCardHeight] = useState<number>();
  const flow = useReactFlow();
  const [place, setPlace] = useState<Place>();
  const drawn = useRef({ places: '', ...NOTHING });

  const parts = selectedNodes.filter((node) => !isJunction(node));
  const ends = selectedNodes.length > 0 ? selectedNodes : nodes.filter(({ id }) => wires.some(({ source, target }) => source === id || target === id));
  const onScreen = <B extends Box>(box: B): B => ({ ...box, x: box.x * zoom + panX, y: box.y * zoom + panY, width: box.width * zoom, height: box.height * zoom });
  const isNarrow = width <= NARROW;

  useLayoutEffect(() => {
    const measure = (): void => setCardHeight(card.current?.offsetHeight || USUAL_HEIGHT);
    measure();
    const observer = new ResizeObserver(measure);
    if (card.current) observer.observe(card.current);
    return () => observer.disconnect();
  }, []);

  /** A part and its words, as one thing the card keeps away from. */
  const wholeOf = (node: DigiNode): Box => boxOfAll([boxOf(node), ...(drawn.current.words.get(node.id) ?? [])]);

  const places = placesOf(nodes, edges);
  useLayoutEffect(() => {
    if (drawn.current.places !== places) drawn.current = { places, ...lookAt(nodes, card.current?.parentElement ?? null) };
    if (isNarrow || !cardHeight || ends.length === 0) return;
    const room = { x: EDGE.side, y: EDGE.top, width: width - 2 * EDGE.side - (isSheetOpen ? SHEET : 0), height: height - EDGE.top - EDGE.bottom };
    const shown = drawn.current.obstacles.map(onScreen).filter((box) => box.x < width && box.y < height && box.x + box.width > 0 && box.y + box.height > 0);
    const around = onScreen(boxOfAll(ends.map(wholeOf)));
    setPlace((last) => {
      const next = placeCard({ width: WIDTH, height: cardHeight }, around, shown, room, last);
      return last && last.x === next.x && last.y === next.y && last.spot === next.spot ? last : next;
    });
    // The places of the parts are in `places`; the rest of `nodes` does not matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, panX, panY, zoom, width, height, cardHeight, isNarrow, isSheetOpen]);

  // On a small screen the circuit makes room, once for each card: after that the view is the user's.
  useLayoutEffect(() => {
    const free = { x: CLEAR.side, y: CLEAR.top, width: width - 2 * CLEAR.side, height: height - CLEAR.top - CARD_FOOT - (cardHeight ?? 0) - CLEAR.card };
    if (!isNarrow || !cardHeight || ends.length === 0 || free.width <= 0 || free.height <= 0) return;
    const near = neighboursOf(ends, nodes, edges);
    const others = nodes.filter((node) => !near.includes(node) && !ends.includes(node));
    const view = viewBeside(boxOfAll(ends.map(wholeOf)), near.map(wholeOf), others.map(wholeOf), free, flow.getViewport());
    const isCalm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    flow.setViewport(view, { duration: isCalm ? 0 : MOVE_MS });
    // Only a card of another size, or another screen, needs other room.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardHeight, width, height, isNarrow]);

  const line = place && cardHeight && !isNarrow ? shortestLine({ ...place, width: WIDTH, height: cardHeight }, [getRectOfNodes(ends), ...ends.flatMap(({ id }) => drawn.current.words.get(id) ?? [])].map(onScreen)) : undefined;
  const [only] = parts;
  return (
    <>
      {line && <svg className="card-line" aria-hidden="true"><path d={line} /></svg>}
      <aside
        ref={card}
        className={`card${isNarrow ? ' card--narrow' : ''}`}
        aria-label="Selection"
        style={isNarrow ? undefined : { transform: `translate(${place?.x ?? 0}px, ${place?.y ?? 0}px)`, visibility: place ? undefined : 'hidden' }}
      >
        {parts.length === 1 && <PartCard node={only} nodes={nodes} edges={edges} updateNodeData={updateNodeData} />}
        {parts.length > 1 && <ManyParts parts={parts} onAlign={isReadOnly ? undefined : onAlign} onCombine={onCombine} />}
        {parts.length === 0 && <Wires count={wires.length || selectedNodes.length} wire={wires[0]} dot={selectedNodes[0]} nodes={nodes} edges={edges} />}
        {(onOpen || !isReadOnly) && (
          <footer className="card__acts">
            {onOpen && <button type="button" onClick={onOpen}><Icon name="chip" />Open</button>}
            {!isReadOnly && parts.length > 0 && <button type="button" onClick={onDuplicate}><Icon name="copy" />Duplicate</button>}
            {!isReadOnly && <button type="button" onClick={onDelete}><Icon name="trash" />Delete</button>}
          </footer>
        )}
      </aside>
    </>
  );
}
