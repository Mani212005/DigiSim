/**
 * @file ElementDialog.tsx
 * @description The window that gives an element its name, its pins and its shape: when parts are
 * combined, and later to change them.
 */

import React, { useEffect, useRef, useState } from 'react';
import type { ElementDesign, PinProposal } from '../logic/library/combine';
import type { ElementPin, ElementShape } from '../types';
import ElementSymbol from './ElementSymbol';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import './ElementDialog.css';

const SHAPES: [ElementShape, string, outline: string][] = [
  ['RECTANGLE', 'Box', 'M11 4H29V24H11ZM4 14H11M29 14H36'],
  ['DIP_CHIP', 'Chip', 'M8 8H32V20H8ZM8 11.5A2.5 2.5 0 0 1 8 16.5M13 8V4M20 8V4M27 8V4M13 24V20M20 24V20M27 24V20'],
  ['TRIANGLE', 'Triangle', 'M12 4V24L30 14ZM4 14H12M30 14H36'],
];
const SIDES: [ElementPin['side'], string][] = [
  ['LEFT', 'Left'],
  ['RIGHT', 'Right'],
  ['TOP', 'Top'],
  ['BOTTOM', 'Bottom'],
];

interface ElementDialogProps {
  title: string;
  /** Text of the button that finishes. */
  action: string;
  name?: string;
  pins: PinProposal[];
  shape?: ElementShape;
  onDone: (design: ElementDesign) => void;
  onClose: () => void;
}

/** What is still wrong with the design, or null. */
function problemWith(name: string, pins: ElementPin[]): string | null {
  if (name.trim() === '') return 'Give it a name.';
  if (pins.some(({ label }) => label.trim() === '')) return 'Every pin needs a name.';
  const labels = pins.map(({ label }) => label.trim());
  const twice = labels.find((label, nth) => labels.indexOf(label) !== nth);
  return twice === undefined ? null : `Two pins are called ${twice}.`;
}

/**
 * Window for an element's name, pins and shape.
 * @param props - What to start from, and what to do with the result
 * @returns The window with a live drawing of the element
 */
function ElementDialog({ title, action, name: givenName = '', pins: givenPins, shape: givenShape, onDone, onClose }: ElementDialogProps): React.ReactElement {
  const [name, setName] = useState(givenName);
  const [pins, setPins] = useState(() => givenPins.map((pin) => ({ ...pin, isUsed: true })));
  const [shape, setShape] = useState<ElementShape>(givenShape ?? 'RECTANGLE');
  const nameField = useRef<HTMLInputElement>(null);
  useEffect(() => nameField.current?.select(), []);

  const used: ElementPin[] = pins.filter(({ isUsed }) => isUsed).map(({ isUsed, isOptional, ...pin }) => pin);
  const problem = problemWith(name, used);
  const canLeaveOut = pins.some(({ isOptional }) => isOptional);

  const change = (id: string, part: Partial<ElementPin & { isUsed: boolean }>): void =>
    setPins((all) => all.map((pin) => (pin.id === id ? { ...pin, ...part } : pin)));
  /** Swap a pin with the one above or below it. */
  const move = (nth: number, by: -1 | 1): void =>
    setPins((all) => {
      const next = [...all];
      [next[nth], next[nth + by]] = [next[nth + by], next[nth]];
      return next;
    });

  return (
    <Dialog title={title} size="small" isForm isBeside onClose={onClose}>
      <form
        className="element-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!problem) onDone({ name: name.trim(), pins: used.map((pin) => ({ ...pin, label: pin.label.trim() })), shape });
        }}
      >
        <div className="element-form__preview" aria-label="Preview">
          <ElementSymbol element={{ name: name.trim() || 'Name', pins: used, symbolShape: shape }} />
        </div>

        <div className="dialog__body element-form__fields">
          <label className="dialog__field">
            Name
            <input ref={nameField} className="dialog__input" value={name} maxLength={40} placeholder="For example Inverter" onChange={(e) => setName(e.target.value)} />
          </label>

          <fieldset>
            <legend>Shape</legend>
            <div className="element-form__shapes">
              {SHAPES.map(([value, text, outline]) => (
                <label key={value}>
                  <input type="radio" name="shape" checked={shape === value} onChange={() => setShape(value)} />
                  <svg viewBox="0 0 40 28" aria-hidden="true"><path d={outline} /></svg>
                  {text}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>Pins</legend>
            {pins.length === 0 && <p>No pins: nothing is connected to these parts. Add an Input or an Output to get one.</p>}
            {pins.map(({ id, label, side, isUsed, isOptional }, nth) => (
              <div key={id} className="element-form__pin">
                {canLeaveOut && (
                  <input
                    type="checkbox"
                    aria-label={`Use ${label} as a pin`}
                    checked={isUsed}
                    disabled={!isOptional}
                    title={isOptional ? undefined : 'Something outside is wired to it, so it has to be a pin.'}
                    onChange={(e) => change(id, { isUsed: e.target.checked })}
                  />
                )}
                <input
                  className="dialog__input"
                  value={label}
                  maxLength={20}
                  aria-label={`Name of pin ${nth + 1}`}
                  disabled={!isUsed}
                  onChange={(e) => change(id, { label: e.target.value })}
                />
                <select
                  className="dialog__input"
                  value={side}
                  aria-label={`Side of ${label}`}
                  disabled={!isUsed}
                  onChange={(e) => change(id, { side: e.target.value as ElementPin['side'] })}
                >
                  {SIDES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
                <button type="button" className="dialog__icon" aria-label={`Move ${label} up`} disabled={nth === 0} onClick={() => move(nth, -1)}>
                  <Icon name="chevronUp" />
                </button>
                <button type="button" className="dialog__icon" aria-label={`Move ${label} down`} disabled={nth === pins.length - 1} onClick={() => move(nth, 1)}>
                  <Icon name="chevronDown" />
                </button>
              </div>
            ))}
          </fieldset>
        </div>

        <footer className="dialog__foot">
          {problem && <p>{problem}</p>}
          <button type="button" className="dialog__button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="dialog__button dialog__button--main" disabled={problem !== null}>
            {action}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

export default ElementDialog;
