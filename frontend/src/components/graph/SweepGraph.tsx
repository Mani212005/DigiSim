/**
 * @file SweepGraph.tsx
 * @description Output against input: the user picks a source to change and a wire or part to see, and
 * the curve shows what that reads at every voltage of the source.
 */

import React, { useMemo, useState } from 'react';
import { useSweep } from '../../hooks/useSweep';
import { isClock } from '../../logic/simulation/clocks';
import type { Watched } from '../../logic/simulation/signalHistory';
import { sweepRange, sweepSources } from '../../logic/simulation/sweep';
import type { SweepRequest, SweepResult } from '../../logic/simulation/sweep';
import { terminalOf } from '../../logic/wiring/pins';
import type { DigiEdge, DigiNode } from '../../types';
import { curveThrough, pointNear, ticksIn, valueRange } from './drawCurve';
import type { Range } from './drawSignal';
import { pickCurrent, wirePicks } from './picks';
import type { WirePick } from './picks';
import { axisWords, withUnit } from './withUnit';

const X_STEPS = 5;
const Y_STEPS = 5;
/** Share of the range that an arrow key moves. */
const KEY_STEP = 0.02;
const KEYS: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 };

const CARRIES_CURRENT: ReadonlySet<string> = new Set(['nmos', 'pmos', 'resistor', 'led', 'potentiometer', 'analogSwitch', 'vsource', 'vdd']);

type Curve = Extract<SweepResult, { kind: 'curve' }>;

interface CurveProps {
  curve: Curve;
  sourceName: string;
  measuredName: string;
}

/** The curve with its axes. Pointing at it, or the arrow keys, read one voltage. */
function CurveChart({ curve: { points, unit, gaps }, sourceName, measuredName }: CurveProps): React.ReactElement {
  const [at, setAt] = useState<number>();
  const ends = [points[0].volts, points[points.length - 1].volts];
  const [from, to]: Range = [Math.min(...ends), Math.max(...ends)];
  const [low, high] = useMemo(() => valueRange(points, Y_STEPS), [points]);
  const x = (volts: number): number => ((volts - from) / (to - from)) * 100;
  const y = (value: number): number => 100 - ((value - low) / (high - low)) * 100;
  const volts = axisWords(to, 'V');
  const onAxis = axisWords(Math.max(high, -low), unit);
  const read = at === undefined ? undefined : pointNear(points, at);
  const words = read && `${volts(read.volts)} gives ${read.value === null ? 'no value' : withUnit(read.value, unit)}`;

  const onPointer = ({ clientX, currentTarget }: React.PointerEvent): void => {
    const { left, width } = currentTarget.getBoundingClientRect();
    setAt(from + Math.min(1, Math.max(0, (clientX - left) / (width || 1))) * (to - from));
  };
  const onKeyDown = (event: React.KeyboardEvent): void => {
    const steps = KEYS[event.key];
    if (steps === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    setAt((old) => Math.min(to, Math.max(from, (old ?? from) + steps * KEY_STEP * (to - from))));
  };

  return (
    <div className="curve">
      <p className="curve__name">{measuredName}</p>
      <output className="curve__reading">{words ?? ''}</output>
      <div
        className="curve__plot"
        role="slider"
        tabIndex={0}
        aria-label={`${measuredName} against ${sourceName}`}
        aria-valuemin={from}
        aria-valuemax={to}
        aria-valuenow={read?.volts ?? from}
        aria-valuetext={words}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={({ pointerType }) => pointerType === 'mouse' && setAt(undefined)}
        onKeyDown={onKeyDown}
        onBlur={() => setAt(undefined)}
      >
        {ticksIn([low, high], Y_STEPS).map((tick) => (
          <span key={tick} className="curve__row" style={{ top: `${y(tick)}%` }}><i>{onAxis(tick)}</i></span>
        ))}
        {ticksIn([from, to], X_STEPS).map((tick) => (
          <span key={tick} className="curve__column" style={{ left: `${x(tick)}%` }}><i>{volts(tick)}</i></span>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {gaps.map((gap) => (
            <rect key={gap.from} className="curve__gap" x={Math.min(x(gap.from), x(gap.to))} y={0} width={Math.abs(x(gap.to) - x(gap.from))} height={100} />
          ))}
          <path className="graph__trace" d={curveThrough(points, x, y)} />
        </svg>
        {read && <span className="curve__cursor" style={{ left: `${x(read.volts)}%` }} />}
        {read && read.value !== null && <span className="curve__dot" style={{ left: `${x(read.volts)}%`, top: `${y(read.value)}%` }} />}
      </div>
      <p className="curve__axis">{sourceName}</p>
      {gaps.map(({ from: start, reason }) => <p key={start} className="curve__note">{reason}</p>)}
    </div>
  );
}

const isGate = ({ handle }: { handle: string | null }): boolean => terminalOf(handle) === 'g';

/** What to start with: an Input, or else the source on a gate, as that is the input of a transistor circuit. */
const firstSource = (sources: DigiNode[], wires: WirePick[]): DigiNode | undefined =>
  sources.find(({ type }) => type === 'input') ??
  sources.find(({ id }) => wires.some(({ net: { pins } }) => pins.some(({ nodeId }) => nodeId === id) && pins.some(isGate))) ??
  sources[0];

/** What to see first: an Output, or else a wire that no source holds and that more than gates are on. */
function firstWire(wires: WirePick[], nodes: DigiNode[]): WirePick | undefined {
  const holds = new Set(nodes.filter(({ type }) => type === 'vsource' || type === 'vdd' || type === 'input').map(({ id }) => id));
  return (
    wires.find(({ pick }) => nodes.some(({ id, type }) => id === pick.nodeId && type === 'output')) ??
    wires.find(({ net: { pins } }) => !pins.every(isGate) && !pins.some(({ nodeId }) => holds.has(nodeId))) ??
    wires[0]
  );
}

interface SweepGraphProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  measured?: Watched;
  onMeasure: (what: Watched) => void;
}

/**
 * The second view of the graph.
 * @param props - The circuit, and what the user chose to see
 * @returns The questions and the curve
 */
export function SweepGraph({ nodes, edges, measured, onMeasure }: SweepGraphProps): React.ReactElement {
  const [chosenId, setChosenId] = useState<string>();
  /** Volts as typed, for the source they were typed for. */
  const [typed, setTyped] = useState<{ sourceId: string; from?: string; to?: string }>();
  const wires = useMemo(() => wirePicks({ nodes, edges }), [nodes, edges]);
  const currents = useMemo(() => nodes.filter(({ type }) => CARRIES_CURRENT.has(type ?? '')).map(pickCurrent), [nodes]);
  const sources = sweepSources(nodes);
  const source = sources.find(({ id }) => id === chosenId) ?? firstSource(sources, wires);
  const choices = [...wires.map(({ pick }) => pick), ...currents];
  const seen = choices.find(({ id }) => id === measured?.id) ?? firstWire(wires, nodes)?.pick;

  const suggested = source && sweepRange(nodes, source.id);
  const own = typed?.sourceId === source?.id ? typed : undefined;
  const shown = { from: own?.from ?? `${suggested?.from}`, to: own?.to ?? `${suggested?.to}` };
  const [from, to] = [shown.from, shown.to].map((text) => (text.trim() === '' ? NaN : Number(text)));
  const isRange = Number.isFinite(from) && Number.isFinite(to) && from !== to;
  const request: SweepRequest | undefined = source && seen && isRange ? { sourceId: source.id, measure: { nodeId: seen.nodeId, what: seen.what }, from, to } : undefined;
  const swept = useSweep(nodes, edges, request);

  if (!source || !seen) {
    return (
      <div className="graph__empty">
        <p>
          {source
            ? 'Wire some parts, then see here what a wire does when the voltage of a source changes.'
            : 'This needs a voltage source or an Input. Its voltage is changed step by step, to see what a wire does.'}
        </p>
      </div>
    );
  }

  const labelOf = (id: string): string => nodes.find((node) => node.id === id)?.data.label ?? '';
  const volts = (end: 'from' | 'to', words: string): React.ReactElement => (
    <label>
      {words}
      <input
        type="number"
        step="any"
        value={shown[end]}
        aria-invalid={!isRange}
        onChange={({ target }) => setTyped({ sourceId: source.id, ...own, [end]: target.value })}
      />
      V
    </label>
  );
  return (
    <div className="sweep">
      <div className="sweep__asked">
        <label>
          Change
          <select value={source.id} onChange={({ target }) => setChosenId(target.value)}>
            {sources.map(({ id, data }) => <option key={id} value={id}>{data.label}</option>)}
          </select>
        </label>
        <div className="sweep__range">
          {volts('from', 'from')}
          {volts('to', 'to')}
        </div>
        <label>
          See
          <select value={seen.id} onChange={({ target }) => onMeasure(choices.find(({ id }) => id === target.value)!)}>
            <optgroup label="Voltage">{wires.map(({ pick }) => <option key={pick.id} value={pick.id}>{pick.label}</option>)}</optgroup>
            {currents.length > 0 && <optgroup label="Current">{currents.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</optgroup>}
          </select>
        </label>
        <p>Or click a wire.</p>
      </div>
      {!isRange && <p className="curve__note" role="status">Give two different voltages.</p>}
      {isRange && swept?.result.kind === 'refused' && <p className="curve__note" role="status">{swept.result.reason}</p>}
      {isRange && swept?.result.kind === 'curve' && swept.result.points.every(({ value }) => value === null) && (
        <div role="status">{swept.result.gaps.map(({ from: start, reason }) => <p key={start} className="curve__note">{reason}</p>)}</div>
      )}
      {isRange && swept?.result.kind === 'curve' && swept.result.points.some(({ value }) => value !== null) && (
        <CurveChart
          curve={swept.result}
          sourceName={labelOf(swept.request.sourceId)}
          measuredName={choices.find(({ nodeId, what }) => nodeId === swept.request.measure.nodeId && JSON.stringify(what) === JSON.stringify(swept.request.measure.what))?.label ?? ''}
        />
      )}
      {nodes.some(isClock) && <p className="curve__note">Clocks stand still for this curve.</p>}
    </div>
  );
}
