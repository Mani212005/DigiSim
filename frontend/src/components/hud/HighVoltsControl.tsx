/**
 * @file HighVoltsControl.tsx
 * @description Shows the voltage that gates, Inputs and clocks put on analog parts. The user can
 * change it as long as no supply on the canvas sets it.
 */

import React from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';
import { highVolts, railVolts, usesHighVolts, withHighVolts } from '../../logic/wiring/highVolts';
import type { DigiNode } from '../../types';

interface HighVoltsControlProps {
  nodes: DigiNode[];
  /** Called with the parts once another voltage was chosen. */
  onChange: (nodes: DigiNode[]) => void;
}

/**
 * The voltage of a logic 1.
 * @param props - The canvas, and what to do with a change
 * @returns The control, or nothing when no part of the circuit needs a voltage
 */
export function HighVoltsControl({ nodes, onChange }: HighVoltsControlProps): React.ReactElement | null {
  if (!usesHighVolts(nodes)) return null;
  const volts = highVolts(nodes);
  if (railVolts(nodes) !== undefined) {
    return (
      <span className="convergence-badge" title="Set by the supply on the canvas">
        Gates drive {volts} V
      </span>
    );
  }

  const apply = ({ currentTarget }: FocusEvent<HTMLInputElement>): void => {
    const chosen = Number(currentTarget.value);
    if (chosen > 0 && currentTarget.validity.valid) {
      if (chosen !== volts) onChange(withHighVolts(nodes, chosen));
    } else {
      currentTarget.value = String(volts);
    }
  };
  return (
    <label className="convergence-badge" title="Voltage that an Input, a gate or a clock at 1 puts on a resistor or an LED">
      Gates drive{' '}
      <input
        key={volts}
        type="number"
        min={0.5}
        max={24}
        step="any"
        defaultValue={volts}
        style={{ width: '4em' }}
        onBlur={apply}
        onKeyDown={({ key, currentTarget }: KeyboardEvent<HTMLInputElement>) => {
          if (key === 'Enter') currentTarget.blur();
        }}
      />{' '}
      V
    </label>
  );
}
