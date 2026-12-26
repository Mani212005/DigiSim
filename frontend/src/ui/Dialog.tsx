/**
 * @file Dialog.tsx
 * @description The one window that lies over the page: a title, a button to close it, and what it is
 * about. The keys go to the window while it is open, and back to where they were afterwards.
 */

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import './dialog.css';

interface DialogProps {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  size?: 'small' | 'normal' | 'wide';
  /** Something may be typed in it, which a click beside the window must not throw away. */
  isForm?: boolean;
  /** At the right, with the circuit still in sight. */
  isBeside?: boolean;
}

const STOPS = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)';

/** Keep Tab going round within the window. */
function keepTabInside(event: React.KeyboardEvent, card: HTMLElement | null): void {
  const stops = Array.from(card?.querySelectorAll<HTMLElement>(STOPS) ?? []);
  const [first, last] = [stops[0], stops[stops.length - 1]];
  const isAtEdge = event.shiftKey ? [first, card].includes(document.activeElement as HTMLElement) : document.activeElement === last;
  if (!isAtEdge) return;
  event.preventDefault();
  (event.shiftKey ? last : first)?.focus();
}

/** A window over the page. */
export function Dialog({ title, children, onClose, size = 'normal', isForm, isBeside }: DialogProps): React.ReactElement {
  const card = useRef<HTMLDivElement>(null);
  const before = useRef(document.activeElement);

  useEffect(() => {
    const cameFrom = before.current;
    if (!card.current?.contains(document.activeElement)) card.current?.focus();
    return () => {
      if (cameFrom instanceof HTMLElement && cameFrom.isConnected) cameFrom.focus();
    };
  }, []);

  // When nothing in the window has the focus, as after a click beside it, the keys still belong to it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.target instanceof Node && card.current?.contains(event.target)) return;
      event.stopPropagation();
      card.current?.focus();
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  // Straight in the page, because where it is opened from may cut it off.
  return createPortal(
    <div
      className={`dialog-scrim${isBeside ? ' dialog-scrim--beside' : ''}`}
      onMouseDown={(event) => {
        if (!isForm && event.target === event.currentTarget) onClose();
      }}
      // The keys of the canvas, such as Delete, must not act on the parts behind the window.
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') onClose();
        if (event.key === 'Tab') keepTabInside(event, card.current);
      }}
    >
      <div ref={card} className={`dialog dialog--${size}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header className="dialog__head">
          <h2>{title}</h2>
          <button type="button" className="dialog__close" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </div>,
    document.body
  );
}
