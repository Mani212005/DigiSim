/**
 * @file BoardView.tsx
 * @description The window that shows the circuit on a board, to turn and to look at closely.
 */

import React, { useEffect, useRef, useState } from 'react';
import type { DigiEdge, DigiNode } from '../../types';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { drawBoard, FIRST_LOOK } from './drawBoard';
import type { BoardLayer } from './drawBoard';
import './BoardView.css';

const LAYERS: [BoardLayer, string][] = [
  ['board', 'Board'],
  ['tracks', 'Tracks'],
  ['parts', 'Parts'],
  ['names', 'Names'],
];
/** Turn for each pixel of a drag. */
const TURN = 0.008;

const between = (low: number, value: number, high: number): number => Math.min(high, Math.max(low, value));

/** The board. */
export function BoardView({ nodes, edges, onClose }: { nodes: DigiNode[]; edges: DigiEdge[]; onClose: () => void }): React.ReactElement {
  const picture = useRef<HTMLCanvasElement>(null);
  const [look, setLook] = useState(FIRST_LOOK);
  const [layers, setLayers] = useState<ReadonlySet<BoardLayer>>(() => new Set(LAYERS.map(([layer]) => layer)));
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (!picture.current) return undefined;
    const observer = new ResizeObserver(([{ contentRect }]) => setSize({ width: contentRect.width, height: contentRect.height }));
    observer.observe(picture.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = picture.current;
    const ctx = size.width > 0 ? canvas?.getContext('2d') : undefined;
    if (!canvas || !ctx) return;
    const density = window.devicePixelRatio || 1;
    canvas.width = size.width * density;
    canvas.height = size.height * density;
    ctx.scale(density, density);
    drawBoard(ctx, { ...size, font: getComputedStyle(canvas).fontFamily }, { nodes, edges }, look, layers);
  }, [nodes, edges, look, layers, size]);

  const toggle = (layer: BoardLayer): void =>
    setLayers((shown) => {
      const next = new Set(shown);
      if (!next.delete(layer)) next.add(layer);
      return next;
    });

  return (
    <Dialog title="3D board" size="wide" onClose={onClose}>
      <div className="dialog__body board-view">
        {nodes.length === 0 ? (
          <p>There is nothing on the canvas yet.</p>
        ) : (
          <>
            <canvas
              ref={picture}
              role="img"
              aria-label="The circuit on a board"
              onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
              onPointerMove={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const { movementX, movementY } = event;
                setLook((now) => ({ ...now, turn: now.turn - movementX * TURN, tilt: between(0, now.tilt - movementY * TURN, 1.35) }));
              }}
              onWheel={({ deltaY }) => setLook((now) => ({ ...now, zoom: between(0.4, now.zoom * Math.exp(-deltaY * 0.0015), 5) }))}
            />
            <div className="board-view__controls">
              {LAYERS.map(([layer, name]) => (
                <label key={layer} className="dialog__check">
                  <input type="checkbox" checked={layers.has(layer)} onChange={() => toggle(layer)} />
                  {name}
                </label>
              ))}
              <span className="board-view__zoom">
                <button type="button" className="dialog__icon" aria-label="Smaller" onClick={() => setLook((now) => ({ ...now, zoom: between(0.4, now.zoom / 1.25, 5) }))}>
                  <Icon name="minus" />
                </button>
                <button type="button" className="dialog__icon" aria-label="Larger" onClick={() => setLook((now) => ({ ...now, zoom: between(0.4, now.zoom * 1.25, 5) }))}>
                  <Icon name="plus" />
                </button>
                <button type="button" className="dialog__button" onClick={() => setLook(FIRST_LOOK)}>Reset view</button>
              </span>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
