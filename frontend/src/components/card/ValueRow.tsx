/**
 * @file ValueRow.tsx
 * @description One value of a part: a slider that looks like a resistor with a pointer on it, and the
 * exact number beside it.
 */

import React, { useState } from 'react';
import type { NodeData } from '../../types';
import { shareOf, valueAt, valueIn } from './fields';
import type { Field } from './fields';

const ZIGZAG = `M0 10H12${'l4 -8 8 16 4 -8'.repeat(11)}H200`;
const SLIDER_STEPS = 200;

interface NumberFieldProps {
  label: string;
  unit?: string;
  value: number;
  min?: number;
  step?: number;
  onChange: (value: number) => void;
}

/** A number that may be half typed: only a real one counts, and leaving the field shows what counts. */
export function NumberField({ label, unit, value, min = -Infinity, step, onChange }: NumberFieldProps): React.ReactElement {
  const [typed, setTyped] = useState<string>();
  const change = (text: string): void => {
    setTyped(text);
    const number = Number(text);
    if (text.trim() !== '' && Number.isFinite(number) && number >= min) onChange(number);
  };
  return (
    <span className="card__number">
      <input
        type="number"
        inputMode="decimal"
        aria-label={label}
        value={typed ?? String(value)}
        min={Number.isFinite(min) ? min : undefined}
        step={step ?? 'any'}
        onChange={({ target }) => change(target.value)}
        onBlur={() => setTyped(undefined)}
      />
      {unit && <em>{unit}</em>}
    </span>
  );
}

interface ValueRowProps {
  field: Field;
  partName: string;
  data: NodeData;
  onChange: (data: Partial<NodeData>) => void;
}

/** A value with its slider. */
export function ValueRow({ field, partName, data, onChange }: ValueRowProps): React.ReactElement {
  const value = valueIn(field, data);
  const share = shareOf(field, value);
  const change = (next: number): void => onChange({ [field.key]: next });
  return (
    <div className="card__row">
      <span>{field.name}</span>
      <span className="pot" style={{ '--share': share } as React.CSSProperties}>
        <svg viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true"><path d={ZIGZAG} /></svg>
        <svg className="pot__used" viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true"><path d={ZIGZAG} /></svg>
        <input
          type="range"
          min={0}
          max={SLIDER_STEPS}
          value={Math.round(share * SLIDER_STEPS)}
          aria-label={`Slide ${field.name.toLowerCase()} for ${partName}`}
          aria-valuetext={`${value} ${field.unit}`}
          onChange={({ target }) => change(valueAt(field, Number(target.value) / SLIDER_STEPS))}
        />
        <i />
      </span>
      <NumberField label={`${field.name} for ${partName}`} unit={field.unit} value={value} min={field.min} step={field.step} onChange={change} />
    </div>
  );
}
