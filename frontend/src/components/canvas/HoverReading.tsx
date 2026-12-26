/**
 * @file HoverReading.tsx
 * @description What a wire or a pin carries, in a word beside the pointer that rests on it.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { wireReader } from '../../logic/simulation/readings';
import { findNets } from '../../logic/wiring/nets';
import type { DigiEdge, DigiNode } from '../../types';
import { isOnNet } from '../graph/picks';
import { withUnit, wordsFor } from '../graph/withUnit';
import { wireCurrents } from './wireCurrents';

/** A pointer that only passes by shows nothing. */
const REST_MS = 120;
/** Below this a current is what solving leaves over. */
const NO_CURRENT = 1e-12;

type Target = string | { nodeId: string; handle: string | null };

interface Hovered {
  target: Target;
  x: number;
  y: number;
}

/** The wire or the pin under the pointer. ReactFlow names a wire only in its test id. */
function targetOf(element: Element | null): Target | undefined {
  const pin = element?.closest('.react-flow__handle');
  if (pin) return { nodeId: pin.getAttribute('data-nodeid') ?? '', handle: pin.getAttribute('data-handleid') };
  return element?.closest('.react-flow__edge')?.getAttribute('data-testid')?.replace(/^rf__edge-/, '');
}

interface HoverReadingProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  canvas: React.RefObject<HTMLElement | null>;
  /** Something is being drawn: the pointer has other work. */
  isOff: boolean;
}

/** Words for one wire, worked out only while the pointer rests on it. */
function Reading({ target, nodes, edges }: Pick<HoverReadingProps, 'nodes' | 'edges'> & { target: Target }): React.ReactElement | null {
  const words = useMemo(() => {
    const net = findNets(nodes, edges).find((one) => isOnNet(one, target));
    if (!net) return undefined;
    const reading = wireReader(nodes, edges)([...net.pins, ...net.junctions.map((nodeId) => ({ nodeId, handle: null }))]);
    const current = typeof target === 'string' ? wireCurrents(nodes, edges).get(target) : undefined;
    return { ...wordsFor(reading), isHigh: reading.kind === 'level' && reading.level === 1, current: current && Math.abs(current) >= NO_CURRENT ? withUnit(Math.abs(current), 'A') : undefined };
  }, [target, nodes, edges]);
  if (!words) return null;
  return (
    <>
      <b className={words.isHigh ? 'is-high' : undefined}>{words.text}</b>
      {words.current && <span>{words.current}</span>}
    </>
  );
}

/**
 * The reading beside the pointer. A finger has no pointer that rests, so there it stays away.
 * @param props - The circuit and the element it is drawn in
 * @returns The words, or nothing
 */
export function HoverReading({ nodes, edges, canvas, isOff }: HoverReadingProps): React.ReactElement | null {
  const [hovered, setHovered] = useState<Hovered>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const element = canvas.current;
    if (!element || isOff) return undefined;
    const clear = (): void => {
      clearTimeout(timer.current);
      setHovered(undefined);
    };
    const onMove = ({ target, clientX, clientY, buttons, pointerType }: PointerEvent): void => {
      clearTimeout(timer.current);
      const found = buttons === 0 && pointerType !== 'touch' ? targetOf(target as Element) : undefined;
      if (!found) {
        setHovered(undefined);
        return;
      }
      const { left, top } = element.getBoundingClientRect();
      timer.current = setTimeout(() => setHovered({ target: found, x: clientX - left, y: clientY - top }), REST_MS);
    };
    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerleave', clear);
    element.addEventListener('pointerdown', clear);
    return () => {
      clear();
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerleave', clear);
      element.removeEventListener('pointerdown', clear);
    };
  }, [canvas, isOff]);

  if (!hovered) return null;
  return (
    <div className="hover-reading" role="tooltip" style={{ left: hovered.x, top: hovered.y }}>
      <Reading target={hovered.target} nodes={nodes} edges={edges} />
    </div>
  );
}
