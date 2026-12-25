/**
 * @file useWiring.test.tsx
 * @description Tests wire-drawing target discovery in useWiring, including joining a
 * long wire whose end nodes are off screen on a large (>60-part) canvas.
 */

import React, { useRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactFlowInstance } from 'reactflow';
import type { DigiEdge, DigiNode, ProjectState } from '../types';
import { useWiring } from './useWiring';

interface HarnessProps {
  circuit: ProjectState;
  onEdit: (next: ProjectState) => void;
  flow: ReactFlowInstance;
}

/** Minimal ReactFlow DOM harness exposing useWiring's connection handlers. */
function WiringHarness({ circuit, onEdit, flow }: HarnessProps): React.ReactElement {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const circuitRef = useRef<ProjectState>(circuit);
  circuitRef.current = circuit;
  const { guide, connection } = useWiring({
    canvas: canvasRef,
    flow,
    circuit: circuitRef,
    enabled: true,
    onEdit,
  });

  return (
    <div>
      <div
        ref={(el) => {
          canvasRef.current = el;
          if (el) {
            el.getBoundingClientRect = () =>
              ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
          }
        }}
        data-testid="canvas"
      >
        <div
          className="react-flow__handle target"
          data-nodeid="m"
          data-handleid=""
          data-handlepos="left"
          ref={(el) => {
            if (el) {
              el.getBoundingClientRect = () =>
                ({ left: 200, top: 395, right: 210, bottom: 405, width: 10, height: 10, x: 200, y: 395, toJSON: () => ({}) } as DOMRect);
            }
          }}
        />
        <svg>
          <g className="react-flow__edge" data-testid="rf__edge-long">
            <path className="react-flow__edge-path" d="M -2000,200 L 2400,200" />
          </g>
        </svg>
      </div>
      <button
        data-testid="start-connect"
        onClick={() =>
          connection.onConnectStart(
            { type: 'mousedown' },
            { nodeId: 'm', handleId: '', handleType: 'target' }
          )
        }
      >
        start
      </button>
      <button data-testid="end-connect" onClick={() => connection.onConnectEnd()}>
        end
      </button>
      <span data-testid="guide-edge">{guide?.edgeId ?? ''}</span>
    </div>
  );
}

describe('useWiring on large canvases (>60 parts)', () => {
  test('can join a new wire to a long wire whose two ends are off screen', () => {
    const farNodes: DigiNode[] = Array.from({ length: 70 }, (_, i) => ({
      id: `f${i}`,
      type: 'input',
      position: { x: -2600, y: 300 + (i - 35) * 60 },
      data: { label: `f${i}`, value: 0 },
    }));
    const nodes: DigiNode[] = [
      { id: 'a', type: 'input', position: { x: -2000, y: 200 }, data: { label: 'a', value: 1 } },
      { id: 'z', type: 'output', position: { x: 2400, y: 200 }, data: { label: 'z', value: 0 } },
      { id: 'm', type: 'output', position: { x: 200, y: 400 }, data: { label: 'm', value: 0 } },
      ...farNodes,
    ];
    const edges: DigiEdge[] = [
      { id: 'long', source: 'a', sourceHandle: null, target: 'z', targetHandle: null },
    ];
    const flow = {
      screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x, y }),
      getZoom: () => 1,
    } as unknown as ReactFlowInstance;

    const onEdit = jest.fn();
    render(<WiringHarness circuit={{ nodes, edges }} onEdit={onEdit} flow={flow} />);

    fireEvent.click(screen.getByTestId('start-connect'));
    fireEvent(window, new MouseEvent('mousemove', { clientX: 500, clientY: 200 }));
    fireEvent.click(screen.getByTestId('end-connect'));

    expect(onEdit).toHaveBeenCalledTimes(1);
    const edited = onEdit.mock.calls[0][0] as ProjectState;
    expect(edited.nodes.some((n) => n.type === 'junction')).toBe(true);
    expect(edited.edges).toHaveLength(3);
  });
});
