/**
 * @file Menu.tsx
 * @description A button with a short list under it. Closes after a choice, on Escape and on a click elsewhere.
 */

import React, { useEffect, useRef, useState } from 'react';

interface MenuItem {
  label: string;
  /** Left out when it cannot be done now; the item is then not shown. */
  run?: () => void;
  shortcut?: string;
  /** Draws a line above this item. */
  isFirstOfGroup?: boolean;
}

interface MenuProps {
  label: string;
  className?: string;
  /** What the button shows. */
  children: React.ReactNode;
  /** Words above the items. */
  heading?: React.ReactNode;
  items: MenuItem[];
  align?: 'left' | 'right';
}

/**
 * Button with a list of actions.
 * @param props - The button, the items, and on which side they line up
 * @returns The button, and the list while open
 */
export function Menu({ label, className = '', children, heading, items, align = 'left' }: MenuProps): React.ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onOutside = (event: MouseEvent): void => {
      if (!root.current?.contains(event.target as Node)) setIsOpen(false);
    };
    // The canvas keeps some clicks to itself, so listen before it does.
    window.addEventListener('mousedown', onOutside, true);
    return () => window.removeEventListener('mousedown', onOutside, true);
  }, [isOpen]);

  return (
    <div
      className="menu"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isOpen) return;
        event.stopPropagation();
        setIsOpen(false);
        root.current?.querySelector('button')?.focus();
      }}
    >
      <button type="button" className={className} aria-label={label} title={label} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        {children}
      </button>
      {isOpen && (
        <div className={`menu__list menu__list--${align}`}>
          {heading && <div className="menu__heading">{heading}</div>}
          {items.map(({ label: item, run, shortcut, isFirstOfGroup }) =>
            run && (
              <button
                key={item}
                type="button"
                className={`menu__item${isFirstOfGroup ? ' menu__item--first' : ''}`}
                onClick={() => {
                  setIsOpen(false);
                  run();
                }}
              >
                {item}
                {shortcut && <kbd>{shortcut}</kbd>}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
