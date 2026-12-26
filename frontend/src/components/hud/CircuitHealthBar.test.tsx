/**
 * @file CircuitHealthBar.test.tsx
 * @description Unit & integration tests for CircuitHealthBar: convergence status,
 * transistor operating region tallying, finding problems and repairing them.
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  CircuitHealthBar,
  summarizeTransistorRegions,
} from './CircuitHealthBar';
import { autoFixCircuit, detectCircuitIssues } from './problems';
import type { DigiEdge, DigiNode } from '../../types';

describe('Circuit Health Diagnostic Logic', () => {
  it('detects un-tied MOSFET bulks when autoBulk is false', () => {
    const nodes: DigiNode[] = [
      { id: 'm1', position: { x: 0, y: 0 }, type: 'nmos', data: { label: 'NMOS1', value: 0, autoBulk: false } },
    ];
    const edges: DigiEdge[] = [];

    const issues = detectCircuitIssues(nodes, edges);
    expect(issues.some((i) => i.type === 'untied_bulk')).toBe(true);
  });

  it('accepts explicit bulk wires on either canvas handle direction', () => {
    const nodes: DigiNode[] = ['m1', 'm2'].map((id) => ({
      id, position: { x: 0, y: 0 }, type: 'nmos', data: { label: id, value: 0, autoBulk: false },
    }));
    const edges: DigiEdge[] = [
      { id: 'e1', source: 'gnd', sourceHandle: 's:gnd', target: 'm1', targetHandle: 't:b' },
      { id: 'e2', source: 'm2', sourceHandle: 's:b', target: 'gnd', targetHandle: 't:gnd' },
    ];

    expect(detectCircuitIssues(nodes, edges)).toEqual([]);
  });

  it('detects floating inputs on logic gates', () => {
    const nodes: DigiNode[] = [
      { id: 'g1', position: { x: 0, y: 0 }, type: 'andGate', data: { label: 'AND1', value: 0 } },
    ];
    const edges: DigiEdge[] = [];

    const issues = detectCircuitIssues(nodes, edges);
    expect(issues.some((i) => i.type === 'floating_input' && i.handleId === 'a')).toBe(true);
    expect(issues.some((i) => i.type === 'floating_input' && i.handleId === 'b')).toBe(true);
  });

  it('reports outputs that drive the same wire', () => {
    const nodes = ['a', 'b'].map((id) => ({ id, type: 'input', position: { x: 0, y: 0 }, data: { label: `Input ${id}` } }));
    const output = { id: 'o', type: 'output', position: { x: 0, y: 0 }, data: { label: 'Out' } };
    const edges = [
      { id: '1', source: 'a', target: 'o' },
      { id: '2', source: 'b', target: 'o' },
    ];
    expect(detectCircuitIssues([...nodes, output], edges)).toEqual([
      expect.objectContaining({ type: 'driver_conflict', message: 'Input a and Input b drive the same wire' }),
    ]);
    expect(detectCircuitIssues([nodes[0], output], edges.slice(0, 1))).toEqual([]);
  });

  it('summarizes transistor operating regions accurately', () => {
    const nodes: DigiNode[] = [
      { id: 'n1', position: { x: 0, y: 0 }, type: 'nmos', data: { label: 'N1', value: 0, region: 'Saturation' } },
      { id: 'n2', position: { x: 0, y: 0 }, type: 'nmos', data: { label: 'N2', value: 0, region: 'Triode' } },
      { id: 'p1', position: { x: 0, y: 0 }, type: 'pmos', data: { label: 'P1', value: 0, region: 'Saturation' } },
      { id: 'p2', position: { x: 0, y: 0 }, type: 'pmos', data: { label: 'P2', value: 0, region: 'Saturation' } },
    ];

    const summary = summarizeTransistorRegions(nodes);
    expect(summary.nmos.saturation).toBe(1);
    expect(summary.nmos.triode).toBe(1);
    expect(summary.pmos.saturation).toBe(2);
    expect(summary.summaryText).toContain('NMOS: 1 Sat, 1 Lin | PMOS: 2 Sat');
  });

  it('does not guess a region for a transistor the solver has not worked out', () => {
    const summary = summarizeTransistorRegions([
      { id: 'n1', position: { x: 0, y: 0 }, type: 'nmos', data: { label: 'N1', value: 0 } },
    ]);
    expect(summary.nmos).toEqual({ saturation: 0, triode: 0, cutoff: 0, total: 1 });
    expect(summary.summaryText).toBe('');
  });

  it('omits incomplete regions when only one transistor has a DC reading', () => {
    const summary = summarizeTransistorRegions([
      { id: 'n1', position: { x: 0, y: 0 }, type: 'nmos', data: { label: 'N1', region: 'Cutoff' } },
      { id: 'p1', position: { x: 0, y: 0 }, type: 'pmos', data: { label: 'P1' } },
    ]);
    expect(summary.summaryText).toBe('');
  });

  it('counts the gates in plain words', () => {
    const gate = (id: string): DigiNode => ({ id, position: { x: 0, y: 0 }, type: 'andGate', data: { label: id } });
    expect(summarizeTransistorRegions([gate('a')]).summaryText).toBe('1 gate');
    expect(summarizeTransistorRegions([gate('a'), gate('b')]).summaryText).toBe('2 gates');
  });

  it('counts only the fixes it made', () => {
    const nodes: DigiNode[] = [{ id: 'r1', position: { x: 0, y: 0 }, type: 'resistor', data: { label: 'R1' } }];
    expect(autoFixCircuit(nodes, [], detectCircuitIssues(nodes, [])).fixedCount).toBe(0);
  });

  it('auto-fixes un-tied bulks and ties floating inputs to GND', () => {
    const nodes: DigiNode[] = [
      { id: 'm1', position: { x: 0, y: 0 }, type: 'nmos', data: { label: 'NMOS1', value: 0, autoBulk: false } },
      { id: 'g1', position: { x: 0, y: 0 }, type: 'andGate', data: { label: 'AND1', value: 0 } },
    ];
    const edges: DigiEdge[] = [];

    const issues = detectCircuitIssues(nodes, edges);
    const fixed = autoFixCircuit(nodes, edges, issues);

    expect(fixed.nodes.find((n) => n.id === 'm1')?.data.autoBulk).toBe(true);
    expect(fixed.nodes.some((n) => n.type === 'ground')).toBe(true);
    expect(fixed.edges.length).toBeGreaterThan(0);
  });
});

describe('CircuitHealthBar Component Rendering', () => {
  it('claims no frame rate or convergence it did not measure', () => {
    const cleanNodes: DigiNode[] = [
      { id: 'in1', position: { x: 0, y: 0 }, type: 'input', data: { label: 'A', value: 1 } },
      { id: 'in2', position: { x: 0, y: 100 }, type: 'input', data: { label: 'B', value: 0 } },
      { id: 'and1', position: { x: 200, y: 50 }, type: 'andGate', data: { label: 'AND1', value: 0 } },
    ];
    const cleanEdges: DigiEdge[] = [
      { id: 'e1', source: 'in1', target: 'and1', targetHandle: 'a' },
      { id: 'e2', source: 'in2', target: 'and1', targetHandle: 'b' },
    ];

    render(
      <CircuitHealthBar
        nodes={cleanNodes}
        edges={cleanEdges}
      />
    );

    expect(screen.getByTestId('circuit-health-bar')).not.toHaveTextContent(/FPS|Converged|iters/i);
    expect(screen.getByTestId('health-simulation')).toHaveTextContent(/^\W*Simulated$/);
    expect(screen.getByTestId('health-clean-badge')).toHaveTextContent(/no problems/i);
  });

  it('counts parts that were not simulated', () => {
    const nodes: DigiNode[] = [
      { id: 'v1', position: { x: 0, y: 0 }, type: 'vsource', data: { label: 'V1', simWarning: 'Not simulated: short', notSimulated: true } },
    ];
    render(<CircuitHealthBar nodes={nodes} edges={[]} />);
    expect(screen.getByTestId('health-simulation')).toHaveTextContent('1 part not simulated');
    expect(screen.queryByTestId('health-clean-badge')).not.toBeInTheDocument();
  });

  it('says calmly that nothing is wired yet, and asks for a fix once there is a wire', () => {
    const part = (id: string, type: string): DigiNode => ({ id, type, position: { x: 0, y: 0 }, data: { label: id, value: 0 } });
    const nodes = [part('A', 'input'), part('B', 'input'), part('Y', 'output'), part('G', 'andGate')];
    const { rerender } = render(<CircuitHealthBar nodes={nodes} edges={[]} />);
    expect(screen.getByText('Not wired yet')).toBeInTheDocument();
    expect(screen.queryByTestId('health-problems')).not.toBeInTheDocument();
    rerender(<CircuitHealthBar nodes={nodes} edges={[{ id: 'e', source: 'A', target: 'G', targetHandle: 'a' }]} />);
    expect(screen.queryByText('Not wired yet')).not.toBeInTheDocument();
    expect(screen.getByTestId('health-problems')).toHaveTextContent('3 problems');
    expect(screen.queryByTestId('health-simulation')).not.toBeInTheDocument();
  });

  it('opens the list of problems', () => {
    const onToggleSheet = jest.fn();
    const nodes: DigiNode[] = [{ id: 'm1', position: { x: 0, y: 0 }, type: 'nmos', data: { label: 'NMOS1', autoBulk: false } }];
    const edges: DigiEdge[] = [{ id: 'e', source: 'm1', target: 'm1' }];
    render(<CircuitHealthBar nodes={nodes} edges={edges} openSheet="problems" onToggleSheet={onToggleSheet} />);
    const button = screen.getByRole('button', { name: '1 problem' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(onToggleSheet).toHaveBeenCalledWith('problems');
  });
});
