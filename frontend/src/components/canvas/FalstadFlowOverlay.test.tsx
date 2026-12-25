/**
 * @file FalstadFlowOverlay.test.tsx
 * @description Verifies FalstadFlowOverlay continues animating when nodes are dragged
 * (position-only changes must not cancel or freeze the animation loop).
 */

import React from 'react';
import { act, render } from '@testing-library/react';
import type { DigiEdge, DigiNode } from '../../types';
import { FalstadFlowOverlay } from './FalstadFlowOverlay';

describe('FalstadFlowOverlay drag continuity', () => {
  const origRaf = window.requestAnimationFrame;
  const origCancelRaf = window.cancelAnimationFrame;

  afterEach(() => {
    window.requestAnimationFrame = origRaf;
    window.cancelAnimationFrame = origCancelRaf;
    document.body.innerHTML = '';
  });

  test('dragging a node does not cancel or freeze the active flow animation', () => {
    let nextId = 1;
    const callbacks = new Map<number, FrameRequestCallback>();
    const cancelled: number[] = [];

    window.requestAnimationFrame = jest.fn((cb: FrameRequestCallback) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    });
    window.cancelAnimationFrame = jest.fn((id: number) => {
      cancelled.push(id);
      callbacks.delete(id);
    });

    // Provide a matching DOM edge path so the animation loop stays active.
    const edgeEl = document.createElement('div');
    edgeEl.className = 'react-flow__edge';
    edgeEl.setAttribute('data-id', 'e1');
    const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    pathEl.setAttribute('class', 'react-flow__edge-path');
    (pathEl as unknown as { getTotalLength: () => number }).getTotalLength = () => 120;
    (pathEl as unknown as { getPointAtLength: (d: number) => { x: number; y: number } }).getPointAtLength = (d) => ({ x: d, y: 10 });
    edgeEl.appendChild(pathEl);
    document.body.appendChild(edgeEl);

    const nodes: DigiNode[] = [
      { id: 'a', type: 'input', position: { x: 0, y: 0 }, data: { label: 'A', value: 1 } },
      { id: 'o', type: 'output', position: { x: 200, y: 0 }, data: { label: 'O', value: 1 } },
    ];
    const edges: DigiEdge[] = [{ id: 'e1', source: 'a', target: 'o' }];

    const { rerender } = render(<FalstadFlowOverlay nodes={nodes} edges={edges} />);
    expect(callbacks.size).toBe(1);

    // Step one animation frame to confirm the loop is live.
    const firstId = Array.from(callbacks.keys())[0];
    act(() => {
      const cb = callbacks.get(firstId)!;
      callbacks.delete(firstId);
      cb(16);
    });
    expect(callbacks.size).toBe(1);

    // Simulate dragging node 'a' (position changes, data reference stays identical).
    const draggedNodes: DigiNode[] = [
      { ...nodes[0], position: { x: 40, y: 25 } },
      nodes[1],
    ];
    rerender(<FalstadFlowOverlay nodes={draggedNodes} edges={edges} />);

    // The active animation frame must NOT have been cancelled or frozen.
    expect(cancelled).toHaveLength(0);
    expect(callbacks.size).toBe(1);
  });
});
