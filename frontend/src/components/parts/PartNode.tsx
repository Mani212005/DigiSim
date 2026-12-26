/**
 * @file PartNode.tsx
 * @description A part on the canvas: its drawing, its pins, its name and its value. Parts differ only
 * in the tables they are drawn from.
 */

import React from 'react';
import type { NodeProps } from 'reactflow';
import type { NodeData, UpdateNodeData } from '../../types';
import { Icon } from '../../ui/Icon';
import { CIRCUIT_ART } from '../../ui/parts/circuitArt';
import { useCanvas } from '../canvas/CanvasContext';
import { pinKey } from '../canvas/levels';
import type { Level } from '../canvas/levels';
import type { NamePlace } from '../canvas/namePlaces';
import { Pins } from './Pins';
import { readingOf, valueOf } from './partValues';
import './parts.css';

const MOSFETS: ReadonlySet<string> = new Set(['nmos', 'pmos']);

/** Whether a transistor joins its two ends now, or an LED gives light, or a switch is closed. */
function isOn(type: string, { region, brightness = 0, closed = false }: NodeData, gate: Level | undefined): boolean {
  if (type === 'analogSwitch') return closed;
  if (type === 'led') return brightness > 0;
  if (region) return region !== 'Cutoff';
  return (type === 'nmos' && gate === 'high') || (type === 'pmos' && gate === 'low');
}

interface DrawnPartProps extends Pick<NodeProps<NodeData>, 'id' | 'type' | 'data'> {
  isReal: boolean;
  /** What each pin carries, in the order of the drawing, as one text so that it compares by value. */
  carried: string;
  /** Where the name stands, when not at its usual place. */
  name?: NamePlace;
  updateNodeData: UpdateNodeData;
}

/** Drawn again only when something about this part changed, not whenever any wire did. */
const DrawnPart = React.memo(function DrawnPart({ id, type, data, isReal, carried, name, updateNodeData }: DrawnPartProps): React.ReactElement {
  const art = CIRCUIT_ART[type];
  const [width, height] = art.size;
  const drawing = (isReal && art.real) || art.symbol;
  const carriedBy = carried.split(' ');
  const levelOf = (terminal: string): Level | undefined => {
    const level = carriedBy[art.pins.findIndex((pin) => pin.terminal === terminal)];
    return level ? (level as Level) : undefined;
  };

  const on = isOn(type, data, levelOf('g'));
  const isLive = on && art.pins.some(({ terminal }) => terminal !== 'g' && levelOf(terminal) === 'high');
  // The bulk pin is only there for who takes care of it.
  const isBulkShown = data.autoBulk === false || levelOf('b') !== undefined;
  const value = valueOf(type, data);
  const reading = readingOf(data);
  const values = (
    <>
      {value && <span className="part__value">{value}</span>}
      {reading && <span className="part__value">{reading}</span>}
      {data.simWarning && (
        <span className="part__warning" title={data.simWarning}>
          <Icon name="warning" size={12} />
        </span>
      )}
    </>
  );

  const classes = [
    'part',
    `part--${type}`,
    `part--${art.words}`,
    name && `part--name-${name}`,
    on && 'part--on',
    isLive && 'part--live',
    MOSFETS.has(type) && !isBulkShown && 'part--plain',
  ];
  return (
    <div className={classes.filter(Boolean).join(' ')} style={{ width, height }} role="group" aria-label={data.label}>
      <svg className="part__art" width={width} height={height} aria-hidden="true">
        {/* A new key per look, so that the part turns over when it changes. */}
        <g key={String(isReal)} className={drawing === art.real ? 'part__real' : 'part__symbol'}>
          {Object.entries(drawing.leads).map(([terminal, d]) => <path key={terminal} className={`lead lead--${levelOf(terminal) ?? 'open'}`} d={d} />)}
          {drawing.body(data)}
        </g>
      </svg>
      {type === 'analogSwitch' && (
        <button type="button" className="part__press" role="switch" aria-checked={on} aria-label={`${data.label} toggle`} onClick={() => updateNodeData(id, { closed: !on })} />
      )}
      <Pins pins={art.pins} levelOf={levelOf} />
      <div className="part__words part__words--name">
        <span className="part__name">{data.label}</span>
        {art.words === 'beside' && values}
      </div>
      {art.words !== 'beside' && <div className="part__words part__words--value">{values}</div>}
    </div>
  );
});

/**
 * A part.
 * @param props - Node id, type and data
 * @returns The part as a symbol or as the real thing
 */
export function PartNode({ id, type, data }: Pick<NodeProps<NodeData>, 'id' | 'type' | 'data'>): React.ReactElement {
  const { levels, isReal, updateNodeData, names } = useCanvas();
  const carried = CIRCUIT_ART[type].pins.map(({ terminal }) => levels.pins.get(pinKey(id, terminal)) ?? '').join(' ');
  return <DrawnPart {...{ id, type, data, isReal, carried, name: names?.get(id), updateNodeData }} />;
}
