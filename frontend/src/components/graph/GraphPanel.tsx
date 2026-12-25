/**
 * @file GraphPanel.tsx
 * @description Signals over time, from left to right: one line per Input, Output and clock, and per
 * wire or part that was picked. Pointing at a moment shows what everything read then.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Graph } from '../../hooks/useGraph';
import { useSignals, useWatched } from '../../hooks/useSignalHistory';
import { SHOWN_CYCLES_PER_SECOND } from '../../logic/simulation/clocks';
import { describeReading } from '../../logic/simulation/readings';
import type { Measurement, Signal, SignalHistory } from '../../logic/simulation/signalHistory';
import type { DigiNode } from '../../types';
import { Icon } from '../../ui/Icon';
import { lineThrough, piecesOf, rangesOf, readingAt, SHOWN_SECONDS, shownTime } from './drawSignal';
import type { Range } from './drawSignal';
import { pickName } from './picks';
import './GraphPanel.css';

/** Height of one line's drawing, and the room above and below its highest and lowest value. */
const HEIGHT = 40;
const ROOM = 4;
/** Milliseconds between two drawings while time runs. */
const FRAME = 32;
const CALM_FRAME = 500;
const TICKS = 2;

const PREFIXES: [number, string][] = [[1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];

/** Three figures and a unit, such as 13.6 mA. */
function withUnit(value: number, unit: 'V' | 'A'): string {
  const [size, prefix] = PREFIXES.find(([least]) => Math.abs(value) >= least) ?? [Infinity, ''];
  return `${Number((value / size).toPrecision(3))} ${prefix}${unit}`;
}

const NO_VALUE = { floating: 'Not driven', undefined: 'Undefined', notSimulated: 'Not simulated' };

function wordsFor(reading: Measurement): { text: string; explanation?: string } {
  if (reading.kind === 'voltage') return { text: withUnit(Math.abs(reading.volts) < 1e-6 ? 0 : reading.volts, 'V') };
  if (reading.kind === 'current') return { text: withUnit(reading.amps, 'A') };
  if (reading.kind === 'level') return { text: `${reading.level}` };
  return { text: NO_VALUE[reading.why], explanation: describeReading(reading).explanation };
}

/** Seconds of the history, moving while time runs and `isHeld` is false. */
function useNow(history: SignalHistory, isMoving: boolean, signals: readonly Signal[]): number {
  const [now, setNow] = useState(history.elapsed);
  useEffect(() => {
    setNow(history.elapsed());
    if (!isMoving) return undefined;
    const wait = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? CALM_FRAME : FRAME;
    const timer = setInterval(() => setNow(history.elapsed()), wait);
    return () => clearInterval(timer);
    // A cleared history is at 0 again, also while paused.
  }, [history, isMoving, signals]);
  return now;
}

interface LineProps {
  signal: Signal;
  name: string;
  range: Range;
  time: Range;
  now: number;
  /** The moment to read; the present when left out. */
  at?: number;
  isPointedAt: boolean;
  onRemove?: () => void;
}

/** One signal: its name, what it reads, and its line. */
function Line({ signal, name, range: [low, high], time: [from, to], now, at, isPointedAt, onRemove }: LineProps): React.ReactElement {
  const x = (time: number): number => ((time - from) / (to - from)) * 100;
  const y = (value: number): number => HEIGHT - ROOM - ((value - low) / (high - low)) * (HEIGHT - 2 * ROOM);
  const pieces = piecesOf(signal.samples, from, now);
  const highs = pieces.filter(({ reading }) => reading.kind === 'level' && reading.level === 1);
  const hasValues = pieces.some((piece) => piece.reading.kind !== 'unknown');
  const reading = readingAt(signal.samples, at ?? now);
  const words = reading && wordsFor(reading);
  const unit = signal.type === 'current' ? 'A' : signal.samples.some((sample) => sample.reading.kind === 'voltage') ? 'V' : undefined;

  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isPointedAt) row.current?.scrollIntoView?.({ block: 'nearest' });
  }, [isPointedAt]);
  return (
    <li ref={row} className={`graph__line${isPointedAt ? ' graph__line--pointed' : ''}`}>
      <span className="graph__name" title={name}>{name}</span>
      <output className={`graph__value${reading?.kind === 'level' && reading.level === 1 ? ' graph__value--high' : reading?.kind === 'unknown' ? ' graph__value--none' : ''}`} title={words?.explanation}>{words?.text ?? ''}</output>
      {onRemove ? (
        <button type="button" className="graph__remove" aria-label={`Remove ${name} from the graph`} onClick={onRemove}>
          <Icon name="close" size={12} />
        </button>
      ) : (
        <span />
      )}
      {/* Where nothing is known there is nothing to draw. */}
      {hasValues && (
        <>
          <span className="graph__scale" aria-hidden="true">
            <span>{unit ? withUnit(high, unit) : 1}</span>
            <span>{unit && low < 0 ? withUnit(low, unit) : 0}</span>
          </span>
          <svg className="graph__drawing" viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
            {highs.map((piece) => <rect key={piece.from} className="graph__area" x={x(piece.from)} y={y(1)} width={x(piece.to) - x(piece.from)} height={y(0) - y(1)} />)}
            <path className="graph__trace" d={lineThrough(pieces, x, y)} />
            {highs.length > 0 && <path className="graph__trace graph__trace--high" d={highs.map((piece) => `M${x(piece.from)} ${y(1)}H${x(piece.to)}`).join('')} />}
          </svg>
        </>
      )}
    </li>
  );
}

/** How long one second here is in the circuit, when it has a clock. */
function slowMotion(megahertz: number): string {
  const seconds = SHOWN_CYCLES_PER_SECOND / (megahertz * 1e6);
  return seconds >= 1e-6 ? `${Number((seconds * 1e6).toPrecision(3))} µs` : `${Number((seconds * 1e9).toPrecision(3))} ns`;
}

interface GraphPanelProps {
  graph: Graph;
  isRunning: boolean;
  onToggleRun: () => void;
  fastestClock?: number;
  /** The one part that is selected, whose current can be added. */
  selected?: DigiNode;
  nodes: DigiNode[];
  hasWires: boolean;
}

/**
 * The graph beside the canvas.
 * @param props - The recorded signals, and what can be added to them
 * @returns The panel
 */
export function GraphPanel({ graph, isRunning, onToggleRun, fastestClock, selected, nodes, hasWires }: GraphPanelProps): React.ReactElement {
  const { history, pointedAt } = graph;
  const signals = useSignals(history);
  const picks = useWatched(history);
  /** Place of the pointer over the lines, from 0 to 1, and the time that was shown when it came. */
  const [pointer, setPointer] = useState<{ share: number; now: number }>();
  const present = useNow(history, isRunning && !pointer, signals);
  const now = pointer?.now ?? present;
  const time = shownTime(now);
  const ranges = useMemo(() => rangesOf(signals), [signals]);
  const at = pointer && Math.min(now, time[0] + pointer.share * (time[1] - time[0]));

  const drawing = useRef<HTMLDivElement>(null);
  const onPointerMove = ({ clientX }: React.PointerEvent): void => {
    const { left = 0, width = 0 } = drawing.current?.getBoundingClientRect() ?? {};
    const share = (clientX - left) / (width || 1);
    setPointer((old) => (share < 0 || share > 1 ? undefined : { share, now: old?.now ?? present }));
  };

  const ticks = Array.from({ length: SHOWN_SECONDS / TICKS + 1 }, (_, nth) => (Math.ceil(time[0] / TICKS) + nth) * TICKS).filter((tick) => tick <= time[1]);
  const share = (moment: number): string => `${((moment - time[0]) / (time[1] - time[0])) * 100}%`;
  const canAddCurrent = selected?.data.current !== undefined && !picks.some(({ nodeId, what }) => what === 'current' && nodeId === selected.id);
  /** The names of today: a part may have a new one since it was picked. */
  const nameOf = ({ id, label }: Signal): string => {
    const one = picks.find((picked) => picked.id === id);
    const node = one && nodes.find((part) => part.id === one.nodeId);
    return node ? pickName(one, node) : label;
  };
  const isLevelsOnly = signals.some(({ type, samples }) => type === 'current' && samples[samples.length - 1]?.reading.kind === 'unknown');

  return (
    <section className="graph" aria-label="Graph">
      <header className="graph__head">
        <h2>Graph</h2>
        <button type="button" onClick={onToggleRun} title="Run or pause everything (Space)">
          <Icon name={isRunning ? 'pause' : 'play'} size={14} />
          {isRunning ? 'Pause' : 'Run'}
        </button>
        <button type="button" onClick={history.restart} disabled={signals.length === 0}>Clear</button>
        <button type="button" className="graph__close" aria-label="Close the graph" onClick={graph.toggle}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {signals.length === 0 ? (
        <div className="graph__empty">
          <p>{hasWires ? 'Click a wire or a pin to draw its voltage here.' : 'Wire some parts, then click a wire to draw its voltage here.'}</p>
          {hasWires && <button type="button" className="graph__all" onClick={graph.addEverything}>Show all voltages</button>}
        </div>
      ) : (
        <>
          <div className="graph__body" onPointerMove={onPointerMove} onPointerLeave={() => setPointer(undefined)}>
            <div className="graph__grid" ref={drawing} aria-hidden="true">
              {ticks.map((tick) => <span key={tick} style={{ left: share(tick) }} />)}
              {at !== undefined && <span className="graph__cursor" style={{ left: share(at) }} />}
            </div>
            <ul>
              {signals.map((signal) => (
                <Line
                  key={signal.id}
                  signal={signal}
                  name={nameOf(signal)}
                  range={ranges.get(signal.id)!}
                  time={time}
                  now={now}
                  at={at}
                  isPointedAt={pointedAt?.id === signal.id}
                  onRemove={picks.some(({ id }) => id === signal.id) ? () => graph.remove(signal.id) : undefined}
                />
              ))}
            </ul>
          </div>
          <div className="graph__axis" aria-hidden="true">
            {ticks.map((tick) => <span key={tick} style={{ left: share(tick) }}>{`${tick} s`}</span>)}
          </div>
          <footer className="graph__foot">
            {canAddCurrent ? (
              <button type="button" onClick={() => graph.addCurrent(selected!)}>
                <Icon name="plus" size={14} />
                {`Current of ${selected!.data.label}`}
              </button>
            ) : (
              <p>Click a wire or a pin to add its voltage.</p>
            )}
            {isLevelsOnly && <p>With an Input or Output, this circuit is solved as 0 and 1 only, without currents.</p>}
            {fastestClock !== undefined && <p>{`Slow motion: 1 s here is ${slowMotion(fastestClock)} in the circuit.`}</p>}
          </footer>
        </>
      )}
    </section>
  );
}
