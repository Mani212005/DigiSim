/**
 * @file ElementSymbol.tsx
 * @description Draws an element: its outline, its name, and the name of each pin. The canvas and
 * the Combine window show the same drawing.
 */

import React from 'react';
import { elementOutline, elementSize, pinPosition } from '../logic/library/elementSymbol';
import type { DrawnElement } from '../logic/library/elementSymbol';
import './ElementSymbol.css';

/**
 * Symbol of an element.
 * @param props - The element, and the connection points to lay over it
 * @returns The drawing at its size on the canvas
 */
function ElementSymbol({ element, children }: { element: DrawnElement; children?: React.ReactNode }): React.ReactElement {
  const { width, height } = elementSize(element);
  return (
    <div className={`element-symbol element-symbol--${(element.symbolShape ?? 'RECTANGLE').toLowerCase()}`} style={{ width, height }}>
      <svg width={width} height={height} aria-hidden="true">
        <path d={elementOutline(element)} />
      </svg>
      <span className="element-symbol__name">{element.name}</span>
      {element.pins.map((pin) => {
        const { x, y } = pinPosition(element, pin);
        return (
          <span
            key={pin.id}
            className={`element-symbol__pin element-symbol__pin--${pin.side.toLowerCase()}`}
            style={{ left: x, top: y }}
          >
            {pin.label}
          </span>
        );
      })}
      {children}
    </div>
  );
}

export default ElementSymbol;
