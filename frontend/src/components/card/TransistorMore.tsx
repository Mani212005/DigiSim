/**
 * @file TransistorMore.tsx
 * @description What only some people need to know about a transistor: its process, fingers and bulk, the
 * threshold the solver found, and the diffusion areas for a layout.
 */

import React from 'react';
import { PDKManager } from '../../logic/pdk/PDKManager';
import type { DigiNode, NodeData, TechNode } from '../../types';
import { withUnit } from '../graph/withUnit';
import { FIELDS, valueIn } from './fields';
import { NumberField } from './ValueRow';

const PROCESSES: TechNode[] = ['180nm', '90nm', '28nm'];

interface TransistorMoreProps {
  node: DigiNode;
  onChange: (data: Partial<NodeData>) => void;
}

/** The rest of a transistor, folded away until it is wanted. */
export function TransistorMore({ node: { type = '', data }, onChange }: TransistorMoreProps): React.ReactElement {
  const { techNode = '180nm', nf = 1, autoBulk = true, vth } = data;
  const [width, length] = FIELDS[type].map((field) => valueIn(field, data));
  const { ad, as, pd, ps } = PDKManager.calculateCDF(techNode, width, length, nf);
  return (
    <details className="card__more">
      <summary>More</summary>
      <div className="card__choice" role="group" aria-label="Process">
        {PROCESSES.map((process) => (
          <button key={process} type="button" aria-pressed={techNode === process} onClick={() => onChange({ techNode: process })}>
            {process.replace('nm', ' nm')}
          </button>
        ))}
      </div>
      <div className="card__row">
        <span>Fingers</span>
        <span />
        <NumberField label={`Fingers for ${data.label}`} value={nf} min={1} step={1} onChange={(next) => onChange({ nf: Math.round(next) })} />
      </div>
      <label className="card__check">
        <input type="checkbox" checked={autoBulk} onChange={({ target }) => onChange({ autoBulk: target.checked })} />
        {`Bulk joined to ${type === 'pmos' ? 'the supply' : 'ground'} by itself`}
      </label>
      <dl>
        <dt>Threshold</dt>
        <dd>{vth === undefined ? 'Not solved' : withUnit(vth, 'V')}</dd>
        <dt>Drain area, edge</dt>
        <dd>{`${ad} µm², ${pd} µm`}</dd>
        <dt>Source area, edge</dt>
        <dd>{`${as} µm², ${ps} µm`}</dd>
      </dl>
    </details>
  );
}
