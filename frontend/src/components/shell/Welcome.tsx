/**
 * @file Welcome.tsx
 * @description The short start for someone new: three things to do, and an example to try them on.
 * It is a small card beside the circuit, and everything behind it keeps working.
 */

import React, { useCallback, useState } from 'react';
import { readStored, writeStored } from '../../logic/browserStore';
import './Welcome.css';

const SEEN_KEY = 'digisim_tour_completed';

interface Welcoming {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  /** The example was just opened and no switch pressed yet. */
  isHinting: boolean;
  /** Close the card for the example. */
  startExample: () => void;
  endHint: () => void;
}

/**
 * Whether the card shows.
 * @param isNew - False for someone who already has a circuit in this browser
 * @returns If it shows, and ways to open and close it. Closed once, it stays closed
 */
export function useWelcome(isNew: boolean): Welcoming {
  const [isOpen, setIsOpen] = useState(() => isNew && readStored(SEEN_KEY) === null);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => {
    writeStored(SEEN_KEY, true);
    setIsOpen(false);
  }, []);
  const [isHinting, setIsHinting] = useState(false);
  const startExample = useCallback(() => {
    close();
    setIsHinting(true);
  }, [close]);
  const endHint = useCallback(() => setIsHinting(false), []);
  return { isOpen, open, close, isHinting, startExample, endHint };
}

/**
 * The card.
 * @param props - What the two buttons do
 * @returns Three short lines and two buttons
 */
export function Welcome({ onExample, onClose }: { onExample: () => void; onClose: () => void }): React.ReactElement {
  return (
    <section className="welcome" aria-label="How it works">
      <h2>How it works</h2>
      <ol>
        <li>Press a switch to change it between 0 and 1.</li>
        <li>Type a part in the black bar to add it.</li>
        <li>Pull a wire from one small circle to another.</li>
      </ol>
      <div className="welcome__buttons">
        <button type="button" className="welcome__main" onClick={onExample}>
          Show an example
        </button>
        <button type="button" onClick={onClose}>
          Got it
        </button>
      </div>
    </section>
  );
}
