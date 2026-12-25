/**
 * @file ElementDialog.tsx
 * @description The window that gives an element its name, its pins and its shape: when parts are
 * combined, and later to change them.
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ElementDesign, PinProposal } from '../logic/library/combine';
import type { ElementPin, ElementShape } from '../types';
import ElementSymbol from './ElementSymbol';
import './ElementDialog.css';

const SHAPES: [ElementShape, string][] = [
  ['RECTANGLE', 'Box'],
  ['DIP_CHIP', 'Chip'],
  ['TRIANGLE', 'Triangle'],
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

  // Straight in the page, because the sidebar would keep the window inside itself.
  return createPortal(
    <div className="review-backdrop">
      <form
        className="review-card element-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        // The canvas shortcuts, such as Delete, must not act on the parts behind the window.
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape') onClose();
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (!problem) onDone({ name: name.trim(), pins: used.map((pin) => ({ ...pin, label: pin.label.trim() })), shape });
        }}
      >
        <h2>{title}</h2>
        <div className="element-dialog__columns">
          <div>
            <label className="element-dialog__name">
              Name
              <input ref={nameField} value={name} maxLength={40} placeholder="For example Inverter" onChange={(e) => setName(e.target.value)} />
            </label>

            <fieldset>
              <legend>Shape</legend>
              {SHAPES.map(([value, text]) => (
                <label key={value}>
                  <input type="radio" name="shape" checked={shape === value} onChange={() => setShape(value)} />
                  {text}
                </label>
              ))}
            </fieldset>

            <fieldset>
              <legend>Pins</legend>
              {pins.length === 0 && <p>No pins: nothing is connected to these parts. Add an Input or an Output to get one.</p>}
              {pins.length > 0 && (
                <table>
                  <thead>
                    <tr>
                      {canLeaveOut && <th>Use</th>}
                      <th>Name</th>
                      <th>Side</th>
                      <th>Order</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pins.map(({ id, label, side, isUsed, isOptional }, nth) => (
                      <tr key={id}>
                        {canLeaveOut && (
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Use ${label} as a pin`}
                              checked={isUsed}
                              disabled={!isOptional}
                              title={isOptional ? undefined : 'Something outside is wired to it, so it has to be a pin.'}
                              onChange={(e) => change(id, { isUsed: e.target.checked })}
                            />
                          </td>
                        )}
                        <td>
                          <input
                            value={label}
                            maxLength={20}
                            aria-label={`Name of pin ${nth + 1}`}
                            disabled={!isUsed}
                            onChange={(e) => change(id, { label: e.target.value })}
                          />
                        </td>
                        <td>
                          <select
                            value={side}
                            aria-label={`Side of ${label}`}
                            disabled={!isUsed}
                            onChange={(e) => change(id, { side: e.target.value as ElementPin['side'] })}
                          >
                            {SIDES.map(([value, text]) => (
                              <option key={value} value={value}>
                                {text}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <button type="button" aria-label={`Move ${label} up`} disabled={nth === 0} onClick={() => move(nth, -1)}>
                            Up
                          </button>
                          <button type="button" aria-label={`Move ${label} down`} disabled={nth === pins.length - 1} onClick={() => move(nth, 1)}>
                            Down
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </fieldset>
          </div>

          <figure>
            <figcaption>Preview</figcaption>
            <div className="element-dialog__preview">
              <ElementSymbol element={{ name: name.trim() || 'Name', pins: used, symbolShape: shape }} />
            </div>
          </figure>
        </div>

        <div className="review-actions">
          {problem && <p className="element-dialog__problem">{problem}</p>}
          <button type="button" className="review-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="review-confirm" disabled={problem !== null}>
            {action}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}

export default ElementDialog;
