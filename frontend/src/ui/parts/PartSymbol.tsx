/**
 * @file PartSymbol.tsx
 * @description Schematic symbols for the parts list, search and inspector. Drawn on a 48 unit
 * box and keyed by node type, so a part looks the same everywhere it is named.
 */

import React from 'react';

const SYMBOLS = {
  pmos: (
    <>
      <path d="M5 24H14.5" />
      <circle cx={17.75} cy={24} r={3.25} />
      <path d="M23 14.5V33.5" />
      <path d="M28.5 12V36" />
      <path d="M28.5 16.5H39V5M28.5 31.5H39V43" />
    </>
  ),
  nmos: (
    <>
      <path d="M5 24H23" />
      <path d="M23 14.5V33.5" />
      <path d="M28.5 12V36" />
      <path d="M28.5 16.5H39V5M28.5 31.5H39V43" />
    </>
  ),
  bjtNpn: (
    <>
      <path d="M5 24H19M19 12V36M19 19.5L34 11V4M19 28.5L34 37V44" />
      <path fill="currentColor" stroke="none" d="M32.6 36.2L25.2 35.6L28.4 30Z" />
    </>
  ),
  bjtPnp: (
    <>
      <path d="M5 24H19M19 12V36M19 19.5L34 11V4M19 28.5L34 37V44" />
      <path fill="currentColor" stroke="none" d="M20.6 18.6L28 18L24.8 12.4Z" />
    </>
  ),
  vdd: <path d="M11 13H37M24 13V41" />,
  ground: <path d="M24 8V24M11 24H37M15.5 30H32.5M20 36H28" />,
  vsource: (
    <>
      <circle cx={24} cy={24} r={12} />
      <path d="M24 3V12M24 36V45M24 15.5V21.5M21 18.5H27M21 29.5H27" />
    </>
  ),
  clockSource: (
    <>
      <circle cx={24} cy={24} r={12} />
      <path d="M36 24H45M18 28V20H24V28H30V20" />
    </>
  ),
  resistor: <path d="M4 24H12l2-6 4 12 4-12 4 12 4-12 4 12 2-6H44" />,
  capacitor: <path d="M4 24H20.5M20.5 13V35M27.5 13V35M27.5 24H44" />,
  inductor: <path d="M4 24H9a3.75 3.75 0 0 1 7.5 0a3.75 3.75 0 0 1 7.5 0a3.75 3.75 0 0 1 7.5 0a3.75 3.75 0 0 1 7.5 0H44" />,
  led: <path d="M4 26H17M17 17V35L31 26ZM31 17V35M31 26H44M29 13L34 8M34 8H30.2M34 8V11.8M35.5 16L40.5 11M40.5 11H36.7M40.5 11V14.8" />,
  analogSwitch: (
    <>
      <path d="M4 26H13.5M34.5 26H44M17.8 24.6L31.5 15.5" />
      <circle cx={16} cy={26} r={2.5} />
      <circle cx={32} cy={26} r={2.5} />
    </>
  ),
  potentiometer: (
    <>
      <path d="M4 28H12l2-6 4 12 4-12 4 12 4-12 4 12 2-6H44M24 6V19" />
      <path fill="currentColor" stroke="none" d="M24 21.5L20.8 15H27.2Z" />
    </>
  ),
  input: <path d="M6 15.5H25L33 24L25 32.5H6ZM33 24H44" />,
  output: <path d="M4 24H13M13 24L21 15.5H42V32.5H21Z" />,
  port: <path d="M8 16.5H27L36 24L27 31.5H8ZM36 24H44" />,
  andGate: <path d="M4 17.5H13M4 30.5H13M13 11H23A13 13 0 0 1 23 37H13ZM36 24H44" />,
  nandGate: (
    <>
      <path d="M4 17.5H11M4 30.5H11M11 11H20A13 13 0 0 1 20 37H11ZM39 24H44" />
      <circle cx={36} cy={24} r={3} />
    </>
  ),
  orGate: <path d="M4 17.5H13M4 30.5H13M10 11C17 19 17 29 10 37C22 37 30 34 36 24C30 14 22 11 10 11ZM36 24H44" />,
  norGate: (
    <>
      <path d="M4 17.5H11M4 30.5H11M8 11C15 19 15 29 8 37C20 37 27 34 33 24C27 14 20 11 8 11ZM39 24H44" />
      <circle cx={36} cy={24} r={3} />
    </>
  ),
  xorGate: <path d="M3 17.5H10M3 30.5H10M8 11C15 19 15 29 8 37M13 11C20 19 20 29 13 37C24 37 31 34 37 24C31 14 24 11 13 11ZM37 24H45" />,
  xnorGate: (
    <>
      <path d="M2 17.5H8M2 30.5H8M6 11C13 19 13 29 6 37M11 11C18 19 18 29 11 37C22 37 28 34 33 24C28 14 22 11 11 11ZM39 24H45" />
      <circle cx={36} cy={24} r={3} />
    </>
  ),
  notGate: (
    <>
      <path d="M4 24H13M13 12V36L32 24ZM38 24H44" />
      <circle cx={35} cy={24} r={3} />
    </>
  ),
  subckt: <path d="M14 11H34V37H14ZM5 24H14M34 24H43M24 4V11M24 37V44" />,
};

type PartSymbolName = keyof typeof SYMBOLS;

interface PartSymbolProps {
  /** A node type. An unknown type is drawn as a plain block. */
  type: string;
  size?: number;
  /** Line width in screen pixels, the same at every size. */
  lineWidth?: number;
}

/**
 * Draws one schematic symbol in the current text colour. The part's name must sit beside it.
 * @param props - Node type, size and line width
 * @returns Inline SVG, hidden from screen readers
 */
export function PartSymbol({ type, size = 32, lineWidth = 1.5 }: PartSymbolProps): React.ReactElement {
  const known = Object.prototype.hasOwnProperty.call(SYMBOLS, type);
  return (
    <svg
      className="part-symbol"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth={(lineWidth * 48) / size}
      strokeLinecap="square"
      aria-hidden
    >
      {SYMBOLS[known ? (type as PartSymbolName) : 'subckt']}
    </svg>
  );
}
