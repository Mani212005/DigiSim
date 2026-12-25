/**
 * @file InteractiveProbeTooltip.tsx
 * @description Floating interactive HUD tooltip rendered when hovering over any canvas
 * wire or node terminal. Displays the solved voltage (with a gauge from 0V -> VDD and a mini
 * sparkline of the last samples), the solved current, and the digital logic state (0/1/X/Z).
 * A value the solver does not have is shown as missing, never filled in.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ANALOG_TYPES, terminalsOfNode } from '../../logic/simulation';
import { findNets, pinsOf } from '../../logic/wiring/nets';
import { isJunction } from '../../logic/wiring/pins';
import { supplyVolts } from '../../logic/wiring/supplies';
import type { DigiEdge, DigiNode, InteractiveProbeTooltipProps, ProbedElectricalState } from '../../types';
import './InteractiveProbeTooltip.css';

const HISTORY_SAMPLE_COUNT = 20;
const DEFAULT_VDD = 5.0;

/**
 * Format electrical current into human-readable uA, mA, or A units.
 *
 * @param amps - Branch current in Amperes
 * @returns Formatted string with appropriate electrical unit
 */
export function formatProbeCurrent(amps: number): string {
  const absA = Math.abs(amps);
  if (absA < 1e-9) return '0.00 µA';
  if (absA < 1e-3) return `${(amps * 1e6).toFixed(2)} µA`;
  if (absA < 1) return `${(amps * 1e3).toFixed(2)} mA`;
  return `${amps.toFixed(3)} A`;
}

/**
 * Format electrical voltage into fixed decimal reading.
 *
 * @param volts - Potential in Volts
 * @returns Formatted voltage string
 */
export function formatProbeVoltage(volts: number): string {
  return `${volts.toFixed(2)} V`;
}

/**
 * Derive digital logic state from numeric or string value.
 *
 * @param val - Logic value or voltage
 * @returns '0' | '1' | 'X' | 'Z'
 */
export function deriveLogicState(val: number | string | undefined, volts?: number): '0' | '1' | 'X' | 'Z' {
  if (val === 1 || val === '1') return '1';
  if (val === 0 || val === '0') return '0';
  if (val === 'Z' || val === 'z') return 'Z';
  if (val === 'X' || val === 'x') return 'X';

  if (volts !== undefined) {
    if (volts >= 2.0) return '1';
    if (volts <= 0.8) return '0';
    return 'X';
  }
  return 'X';
}

/** Parts with one current, so a wire that is alone on a terminal carries it. */
const TWO_TERMINAL_TYPES: ReadonlySet<string> = new Set([
  'vsource',
  'vdd',
  'resistor',
  'potentiometer',
  'analogSwitch',
  'led',
]);

/**
 * Terminal name behind a wire handle.
 * @param node - Part the wire ends on
 * @param handle - Handle id, or none for a part's first terminal
 * @returns Terminal name
 */
const terminalName = (node: DigiNode, handle: string | null | undefined): string =>
  handle ? handle.replace(/^[ts]:/, '') : terminalsOfNode(node)[0] ?? '';

/**
 * Solved voltage at one terminal.
 * @param node - Part
 * @param terminal - Terminal name
 * @returns Volts to ground, or undefined when the solver has none
 */
function terminalVoltage(node: DigiNode, terminal: string): number | undefined {
  if (node.data.notSimulated) return undefined;
  const solved = node.data.voltages?.[terminal];
  if (solved !== undefined) return solved;
  if (node.type === 'ground') return 0;
  if (node.type === 'vdd') return supplyVolts(node);
  // Rails of a transistor logic circuit: the switch solver takes a supply's negative side as ground.
  if (node.type === 'vsource' && !node.data.voltages) return terminal === 'neg' ? 0 : node.data.param;
  return undefined;
}

/**
 * Current in a wire, when one of its ends proves it: the wire is the only one on a terminal
 * of a part whose current is solved. Where wires branch, the split is not known.
 * @param edge - Probed wire
 * @param edges - All wires
 * @param nodeMap - Parts by id
 * @returns Amps, or undefined
 */
function wireCurrent(edge: DigiEdge, edges: DigiEdge[], nodeMap: Map<string, DigiNode>): number | undefined {
  for (const end of [
    { id: edge.source, handle: edge.sourceHandle },
    { id: edge.target, handle: edge.targetHandle },
  ]) {
    const node = nodeMap.get(end.id);
    if (!node || node.data.current === undefined) continue;
    const terminal = terminalName(node, end.handle);
    const isFetChannel = (node.type === 'nmos' || node.type === 'pmos') && (terminal === 'd' || terminal === 's');
    if (!TWO_TERMINAL_TYPES.has(node.type ?? '') && !isFetChannel) continue;
    const wires = edges.filter(
      (e) =>
        (e.source === node.id && terminalName(node, e.sourceHandle) === terminal) ||
        (e.target === node.id && terminalName(node, e.targetHandle) === terminal)
    );
    if (wires.length === 1) return node.data.current;
  }
  return undefined;
}

/**
 * Logic level of a part, from its value for logic parts and from the voltage where that was solved.
 * @param node - Probed part
 * @param volts - Voltage at the probe, if known
 * @returns '0' | '1' | 'X' | 'Z'
 */
const logicStateOf = (node: DigiNode | undefined, volts: number | undefined): '0' | '1' | 'X' | 'Z' => {
  const level = ANALOG_TYPES.has(node?.type ?? '') ? undefined : (node?.data.value as string | number | undefined);
  // A gate that drives an analog part has a level of its own, at whatever voltage.
  const isDriven = volts !== undefined && (node?.data.voltages !== undefined || (level !== 0 && level !== 1));
  return deriveLogicState(isDriven ? undefined : level, volts);
};

/**
 * Interactive Probe Tooltip Component.
 *
 * @param props - Schematic nodes, edges, and VDD reference
 * @returns Floating glassmorphic HUD tooltip
 */
export function InteractiveProbeTooltip({
  nodes,
  edges,
  vdd: defaultVdd = DEFAULT_VDD,
  visible = true,
}: InteractiveProbeTooltipProps): React.ReactElement | null {
  const [probeState, setProbeState] = useState<ProbedElectricalState | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isVisible, setIsVisible] = useState(false);

  let maxSupply = 0;
  for (const n of nodes) {
    if (n.type === 'vsource' || n.type === 'vdd') {
      const p = n.data.param ?? 0;
      if (p > maxSupply) maxSupply = p;
    }
  }
  const vdd = maxSupply || defaultVdd;

  // History buffer for sparkline waveforms keyed by target ID
  const historyMapRef = useRef<Map<string, number[]>>(new Map());
  const activeTargetRef = useRef<string | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  /**
   * Detect and sample live electrical parameters for a wire/terminal/node.
   * Memoized so pointer-listener and sampling effects can depend on it safely.
   * @param targetType - Whether the target is a wire, terminal, or node body
   * @param targetId - Edge id for wires, node id otherwise
   * @param extraId - Terminal handle id for terminal targets
   * @returns Live electrical state snapshot, or null when the target is gone
   */
  const resolveElectricalState = useCallback((
    targetType: 'wire' | 'terminal' | 'node',
    targetId: string,
    extraId?: string
  ): ProbedElectricalState | null => {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));

    /** Add one reading to a target's history; without a reading there is none. */
    const sample = (key: string, volts: number | undefined): number[] => {
      if (volts === undefined) {
        historyMapRef.current.delete(key);
        return [];
      }
      const history = [...(historyMapRef.current.get(key) ?? []), volts].slice(-HISTORY_SAMPLE_COUNT);
      historyMapRef.current.set(key, history);
      return history;
    };

    if (targetType === 'wire') {
      const edge = edges.find((e) => e.id === targetId);
      if (!edge) return null;

      const junction = [nodeMap.get(edge.source), nodeMap.get(edge.target)].find(isJunction);
      const pins = junction
        ? findNets(nodes, edges).find((net) => net.edges.includes(edge))?.pins ?? []
        : pinsOf(edge).filter(({ nodeId }) => nodeMap.has(nodeId));
      const [srcNode, tgtNode] = pins.map(({ nodeId }) => nodeMap.get(nodeId));
      const voltage = pins
        .map((pin) => {
          const node = nodeMap.get(pin.nodeId)!;
          return terminalVoltage(node, terminalName(node, pin.handle));
        })
        .find((volts) => volts !== undefined);
      const others = pins.length > 2 ? ` + ${pins.length - 2} more` : '';

      return {
        targetType: 'wire',
        targetId: edge.id,
        label: `Wire: ${srcNode?.data.label ?? edge.source} ➔ ${tgtNode?.data.label ?? edge.target}${others}`,
        subLabel: junction
          ? `Joins ${pins.length} terminals`
          : `Net e${edge.source}-${edge.target}${edge.targetHandle ? ` (pin ${edge.targetHandle.toUpperCase()})` : ''}`,
        voltage,
        current: wireCurrent(edge, edges, nodeMap),
        logicState: logicStateOf(junction ?? srcNode, voltage),
        history: sample(`wire:${edge.id}`, voltage),
        vdd,
        simWarning: srcNode?.data.simWarning ?? tgtNode?.data.simWarning,
      };
    }

    if (targetType === 'terminal' || targetType === 'node') {
      const node = nodeMap.get(targetId);
      if (!node) return null;
      if (isJunction(node)) {
        const wire = edges.find(({ source, target }) => source === node.id || target === node.id);
        return wire ? resolveElectricalState('wire', wire.id) : null;
      }

      const handle = extraId || (targetType === 'terminal' ? 'terminal' : 'main');
      const voltage =
        targetType === 'terminal' ? terminalVoltage(node, terminalName(node, extraId)) : node.data.voltageDrop;

      return {
        targetType,
        targetId: node.id,
        label: `${targetType === 'terminal' ? 'Terminal' : 'Node'}: ${node.data.label}`,
        subLabel: `${node.type?.toUpperCase()} [Port: ${handle.toUpperCase()}]`,
        voltage,
        current: node.data.current,
        // The voltage across an analog part is not a level.
        logicState:
          targetType === 'node' && ANALOG_TYPES.has(node.type ?? '') ? undefined : logicStateOf(node, voltage),
        operatingRegion: node.data.region,
        history: sample(`term:${node.id}:${handle}`, voltage),
        vdd,
        resistance: node.type === 'resistor' ? node.data.param : undefined,
        simWarning: node.data.simWarning,
      };
    }

    return null;
  }, [nodes, edges, vdd]);

  // Attach global DOM pointer listeners on canvas elements
  useEffect(() => {
    if (!visible) return;

    const handlePointerMove = (e: MouseEvent): void => {
      const target = e.target as HTMLElement | SVGElement | null;
      if (!target) return;

      const edgeEl = target.closest('.react-flow__edge');
      const edgePathEl = target.closest('.react-flow__edge-path');

      if (edgeEl || edgePathEl) {
        const edgeId =
          // ReactFlow names a wire only in its test id.
          edgeEl?.getAttribute('data-testid')?.replace(/^rf__edge-/, '') ||
          edgeEl?.getAttribute('data-id') ||
          edgeEl?.getAttribute('id') ||
          edgePathEl?.getAttribute('id')?.replace(/^edge-/, '') ||
          '';

        if (edgeId) {
          activeTargetRef.current = `wire:${edgeId}`;
          const state = resolveElectricalState('wire', edgeId);
          if (state) {
            setProbeState(state);
            setPos({ x: e.clientX, y: e.clientY });
            setIsVisible(true);
            return;
          }
        }
      }

      const handleEl = target.closest('.react-flow__handle');
      if (handleEl) {
        const nodeId = handleEl.getAttribute('data-nodeid') || handleEl.closest('.react-flow__node')?.getAttribute('data-id') || '';
        const handleId = handleEl.getAttribute('data-handleid') || '';

        if (nodeId) {
          activeTargetRef.current = `term:${nodeId}:${handleId}`;
          const state = resolveElectricalState('terminal', nodeId, handleId);
          if (state) {
            setProbeState(state);
            setPos({ x: e.clientX, y: e.clientY });
            setIsVisible(true);
            return;
          }
        }
      }

      const nodeEl = target.closest('.react-flow__node');
      if (nodeEl && !target.closest('.nodrag') && !target.closest('input') && !target.closest('button')) {
        const nodeId = nodeEl.getAttribute('data-id') || '';
        if (nodeId) {
          activeTargetRef.current = `node:${nodeId}`;
          const state = resolveElectricalState('node', nodeId);
          if (state) {
            setProbeState(state);
            setPos({ x: e.clientX, y: e.clientY });
            setIsVisible(true);
            return;
          }
        }
      }

      activeTargetRef.current = null;
      setIsVisible(false);
    };

    const handleMouseLeave = (): void => {
      activeTargetRef.current = null;
      setIsVisible(false);
    };

    window.addEventListener('mousemove', handlePointerMove);
    document.addEventListener('mouseleave', handleMouseLeave);

    return () => {
      window.removeEventListener('mousemove', handlePointerMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, [visible, resolveElectricalState]);

  // Continuous waveform sampling clock for active probe
  useEffect(() => {
    if (!isVisible || !probeState) return;

    const interval = setInterval(() => {
      if (!activeTargetRef.current || !probeState) return;

      const [kind, id1, id2] = activeTargetRef.current.split(':');
      let targetType: 'wire' | 'terminal' | 'node' = 'wire';
      if (kind === 'term') targetType = 'terminal';
      if (kind === 'node') targetType = 'node';

      const updated = resolveElectricalState(targetType, id1, id2);
      if (updated) setProbeState(updated);
      // What was under the pointer has been deleted or rewired.
      else setIsVisible(false);
    }, 100);

    return () => clearInterval(interval);
  }, [isVisible, probeState, resolveElectricalState]);

  if (!visible || !probeState) return null;

  // Viewport edge collision prevention
  const width = 260;
  const height = 240;
  const screenW = window.innerWidth;
  const screenH = window.innerHeight;

  let left = pos.x + 16;
  let top = pos.y + 16;

  if (left + width > screenW - 16) {
    left = pos.x - width - 16;
  }
  if (top + height > screenH - 16) {
    top = pos.y - height - 16;
  }

  const { voltage, current } = probeState;
  const gaugePercent = Math.min(100, Math.max(0, ((voltage ?? 0) / (probeState.vdd || DEFAULT_VDD)) * 100));

  const svgWidth = 220;
  const svgHeight = 36;
  const padding = 4;
  const samples = probeState.history.length > 0 ? probeState.history : [0];

  const maxV = Math.max(probeState.vdd || DEFAULT_VDD, ...samples, 0.1);
  const minV = 0;

  const points = samples.map((val, idx) => {
    const x = padding + (idx / Math.max(1, samples.length - 1)) * (svgWidth - padding * 2);
    const normalized = (val - minV) / (maxV - minV);
    const y = svgHeight - padding - normalized * (svgHeight - padding * 2);
    return { x, y };
  });

  const pathD = points.reduce((acc, pt, idx) => `${acc} ${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)},${pt.y.toFixed(1)}`, '');
  const areaD = `${pathD} L ${points[points.length - 1].x.toFixed(1)},${svgHeight} L ${points[0].x.toFixed(1)},${svgHeight} Z`;
  const lastPt = points[points.length - 1] || { x: svgWidth - padding, y: svgHeight / 2 };

  return (
    <div
      ref={tooltipRef}
      className={`interactive-probe-tooltip ${isVisible ? 'probe-tooltip--visible' : 'probe-tooltip--hidden'}`}
      style={{ left: `${left}px`, top: `${top}px` }}
      data-testid="interactive-probe-tooltip"
      role="tooltip"
    >
      <div className="probe-header">
        <div className="probe-title-group">
          <div className="probe-badge-row">
            <span className="probe-target-icon">⚡</span>
            <span className="probe-target-title">{probeState.label}</span>
          </div>
          {probeState.subLabel && <span className="probe-sublabel">{probeState.subLabel}</span>}
        </div>
        {probeState.logicState && (
        <span
          className={`probe-logic-badge probe-logic--${probeState.logicState}`}
          data-testid="probe-logic"
          title={`Digital Logic Level: ${probeState.logicState}`}
        >
          {probeState.logicState === '1' ? 'HIGH (1)' : probeState.logicState === '0' ? 'LOW (0)' : probeState.logicState === 'Z' ? 'HI-Z' : 'UNDEF (X)'}
        </span>
        )}
      </div>

      <div className="probe-readings-grid">
        <div className="probe-metric-card">
          <div className="probe-metric-label">
            <span>{probeState.targetType === 'node' ? 'Voltage across' : 'Voltage'}</span>
          </div>
          <div className="probe-metric-value probe-metric-value--volts" data-testid="probe-voltage">
            {voltage === undefined ? 'Not simulated' : formatProbeVoltage(voltage)}
          </div>
        </div>

        <div className="probe-metric-card">
          <div className="probe-metric-label">
            <span>Current</span>
          </div>
          <div className="probe-metric-value probe-metric-value--amps" data-testid="probe-current">
            {current !== undefined
              ? formatProbeCurrent(current)
              : voltage === undefined
                ? 'Not simulated'
                : 'Not known here'}
          </div>
        </div>
      </div>

      {voltage !== undefined && (
      <>
      <div className="probe-gauge-container">
        <div className="probe-gauge-header">
          <span>0V</span>
          <span>VDD ({probeState.vdd?.toFixed(1) ?? '5.0'}V)</span>
        </div>
        <div className="probe-gauge-track">
          <div
            className="probe-gauge-fill"
            style={{ width: `${gaugePercent}%` }}
            data-testid="probe-gauge-fill"
          />
        </div>
      </div>

      <div className="probe-waveform-container" data-testid="probe-sparkline">
        <div className="probe-waveform-header">
          <span>Last {samples.length} sample{samples.length === 1 ? '' : 's'}</span>
          <span>{formatProbeVoltage(voltage)}</span>
        </div>
        <svg
          className="probe-waveform-svg"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="sparkline-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#00F0FF" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#00F0FF" stopOpacity="0.0" />
            </linearGradient>
            <filter id="glow-wave" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="1.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <line x1="0" y1={svgHeight / 2} x2={svgWidth} y2={svgHeight / 2} stroke="rgba(255,255,255,0.08)" strokeDasharray="3,3" />
          <line x1="0" y1={svgHeight - padding} x2={svgWidth} y2={svgHeight - padding} stroke="rgba(255,255,255,0.12)" />

          <path d={areaD} fill="url(#sparkline-grad)" />
          <path
            d={pathD}
            fill="none"
            stroke="#00F0FF"
            strokeWidth="1.8"
            filter="url(#glow-wave)"
          />

          <circle
            cx={lastPt.x}
            cy={lastPt.y}
            r="3"
            fill="#4ade80"
            className="sparkline-pulse-dot"
          />
        </svg>
      </div>
      </>
      )}

      {(probeState.operatingRegion || probeState.simWarning || probeState.resistance) && (
        <div className="probe-footer">
          {probeState.operatingRegion && (
            <span
              className={`probe-region-pill ${
                probeState.operatingRegion === 'Saturation'
                  ? 'probe-region--sat'
                  : probeState.operatingRegion === 'Triode'
                  ? 'probe-region--triode'
                  : 'probe-region--cutoff'
              }`}
            >
              Region: {probeState.operatingRegion}
            </span>
          )}
          {probeState.resistance !== undefined && (
            <span className="probe-region-pill">R = {probeState.resistance} Ω</span>
          )}
          {probeState.simWarning && (
            <span className="probe-warning-text" title={probeState.simWarning}>
              ⚠️ {probeState.simWarning}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default React.memo(InteractiveProbeTooltip);
