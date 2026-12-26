/**
 * @file Icon.tsx
 * @description The one set of line icons for DigiSim controls. Drawn on a 16 unit box.
 */

import React from 'react';

const GLYPHS = {
  search: (
    <>
      <circle cx={7} cy={7} r={4.25} />
      <path d="M10.25 10.25L13.5 13.5" />
    </>
  ),
  chevronDown: <path d="M4.5 6.25L8 9.75L11.5 6.25" />,
  chevronRight: <path d="M6.25 4.5L9.75 8L6.25 11.5" />,
  plus: <path d="M8 3.25V12.75M3.25 8H12.75" />,
  minus: <path d="M3.25 8H12.75" />,
  fit: <path d="M2.75 6V2.75H6M10 2.75H13.25V6M13.25 10V13.25H10M6 13.25H2.75V10" />,
  hand: <path d="M5.5 8.5V4A1 1 0 0 1 7.5 4V7.25V2.9A1 1 0 0 1 9.5 2.9V7.25V3.9A1 1 0 0 1 11.5 3.9V7.75V5.6A1 1 0 0 1 13.5 5.6V9.5A4.25 4.25 0 0 1 9.25 13.75H8.6A4 4 0 0 1 5.5 12.3L2.9 9.2A1 1 0 0 1 4.4 7.9L5.5 9" />,
  graph: <path d="M1.75 11.75H4.5V4.25H8V11.75H11.5V4.25H14.25" />,
  pause: <path d="M5.75 3.75V12.25M10.25 3.75V12.25" strokeWidth={2} />,
  play: <path fill="currentColor" stroke="none" d="M5 3.25L12.5 8L5 12.75Z" />,
  step: (
    <>
      <path fill="currentColor" stroke="none" d="M3.75 3.75L9.75 8L3.75 12.25Z" />
      <path d="M12 3.75V12.25" />
    </>
  ),
  reset: <path d="M3.25 8A4.75 4.75 0 1 0 4.9 4.4M4.9 1.9V4.6H7.6" />,
  undo: <path d="M5.5 3L2.75 5.75L5.5 8.5M2.75 5.75H9.5A3.5 3.5 0 0 1 9.5 12.75H6" />,
  redo: <path d="M10.5 3L13.25 5.75L10.5 8.5M13.25 5.75H6.5A3.5 3.5 0 0 0 6.5 12.75H10" />,
  cursor: <path d="M3.5 2.75L12.75 7L8.75 8.6L7 12.75Z" />,
  wire: (
    <>
      <path d="M2 12H8V4H14" />
      <circle fill="currentColor" stroke="none" cx={8} cy={8} r={1.4} />
    </>
  ),
  probe: <path d="M9.5 3.5L12.5 6.5M10.9 2.1L13.9 5.1L6.5 12.5L3.5 9.5ZM5 11L2 14" />,
  trash: <path d="M2.75 4.25H13.25M6 4.25V2.75H10V4.25M4.25 4.25L4.9 13.25H11.1L11.75 4.25" />,
  copy: <path d="M5.75 5.75H13.25V13.25H5.75ZM10.25 5.75V2.75H2.75V10.25H5.75" />,
  combine: <path d="M2.75 2.75H9.75V6.25H13.25V13.25H6.25V9.75H2.75Z" />,
  alignColumn: <path d="M8 1.75V14.25M4 4H12V6.5H4ZM5.5 9.5H10.5V12H5.5Z" />,
  alignRow: <path d="M1.75 8H14.25M4 4H6.5V12H4ZM9.5 5.5H12V10.5H9.5Z" />,
  alignSpace: <path d="M1.75 2.5V13.5M14.25 2.5V13.5M6.25 5H9.75V11H6.25Z" />,
  parts: <path d="M2.75 2.75H6.75V6.75H2.75ZM9.25 2.75H13.25V6.75H9.25ZM2.75 9.25H6.75V13.25H2.75ZM9.25 9.25H13.25V13.25H9.25Z" />,
  library: <path d="M3 2.75V13.25M6.25 2.75V13.25M9 3.2L12.6 13" />,
  folder: <path d="M2.25 12.75V3.25H6L7.5 5H13.75V12.75Z" />,
  netlist: <path d="M5.75 4H13.5M5.75 8H13.5M5.75 12H13.5M2.5 4H3M2.5 8H3M2.5 12H3" />,
  examples: <path d="M2.25 3.25H13.75V12.75H2.25ZM2.25 9.5L5.5 6.75L8.5 9.25L10.5 7.75L13.75 10.25" />,
  chip: <path d="M4.5 4.5H11.5V11.5H4.5ZM6.5 4.5V2M9.5 4.5V2M6.5 14V11.5M9.5 14V11.5M4.5 6.5H2M4.5 9.5H2M14 6.5H11.5M14 9.5H11.5" />,
  help: (
    <>
      <circle cx={8} cy={8} r={5.75} />
      <path d="M6.25 6.4A1.8 1.8 0 1 1 8.6 8.1C8.15 8.3 8 8.6 8 9.1M8 11.1V11.2" />
    </>
  ),
  check: <path d="M3.25 8.5L6.5 11.75L12.75 4.75" />,
  menu: <path d="M2.5 4.5H13.5M2.5 8H13.5M2.5 11.5H13.5" />,
  close: <path d="M4 4L12 12M12 4L4 12" />,
  grip: <path d="M6 4V4.1M10 4V4.1M6 8V8.1M10 8V8.1M6 12V12.1M10 12V12.1" strokeWidth={1.8} />,
  share: <path d="M8 10V2.5M5 5.25L8 2.25L11 5.25M3 8.5V13.25H13V8.5" />,
  panel: <path d="M2.25 3H13.75V13H2.25ZM6.25 3V13" />,
  chevronLeft: <path d="M9.75 4.5L6.25 8L9.75 11.5" />,
  camera: (
    <>
      <path d="M2.25 4.75H5L6 3H10L11 4.75H13.75V12.75H2.25Z" />
      <circle cx={8} cy={8.6} r={2.25} />
    </>
  ),
  download: <path d="M8 2.5V10M5 7.25L8 10.25L11 7.25M3 10.5V13.25H13V10.5" />,
  upload: <path d="M8 10.25V2.75M5 5.5L8 2.5L11 5.5M3 10.5V13.25H13V10.5" />,
  lock: <path d="M3.5 7.25H12.5V13.25H3.5ZM5.25 7.25V5.25A2.75 2.75 0 0 1 10.75 5.25V7.25" />,
  user: (
    <>
      <circle cx={8} cy={5.5} r={2.75} />
      <path d="M2.75 13.5C3.4 10.9 5.4 9.75 8 9.75C10.6 9.75 12.6 10.9 13.25 13.5" />
    </>
  ),
  assistant: <path d="M2.5 3H13.5V11H8.5L5.25 13.5V11H2.5ZM5.5 6H10.5M5.5 8.25H8.5" />,
  board: <path d="M8 1.9L13.5 5V11L8 14.1L2.5 11V5ZM2.5 5L8 8.1L13.5 5M8 8.1V14.1" />,
  terminal: <path d="M2.25 3H13.75V13H2.25ZM4.75 6L6.75 8L4.75 10M8.25 10.25H11" />,
  keyboard: <path d="M1.75 4H14.25V12H1.75ZM4.25 6.5H4.3M6.75 6.5H6.8M9.25 6.5H9.3M11.75 6.5H11.8M5 9.5H11" />,
  edit: <path d="M3 13L3.6 10.2L10.7 3.1L12.9 5.3L5.8 12.4ZM9.2 4.6L11.4 6.8" />,
  warning: <path d="M8 2.5L14.25 13.25H1.75ZM8 6.5V9.5M8 11.35V11.4" />,
  error: (
    <>
      <circle cx={8} cy={8} r={5.75} />
      <path d="M8 4.9V8.6M8 10.9V10.95" />
    </>
  ),
  retry: <path d="M12.75 8A4.75 4.75 0 1 1 11.1 4.4M11.1 1.9V4.6H8.4" />,
  pin: <path d="M5.5 2.5H10.5M6.25 2.5V6.5L4.25 9.25H11.75L9.75 6.5V2.5M8 9.25V13.75" />,
  settings: (
    <>
      <path d="M2.5 5H8.25M11.75 5H13.5M2.5 11H4.25M7.75 11H13.5" />
      <circle cx={10} cy={5} r={1.75} />
      <circle cx={6} cy={11} r={1.75} />
    </>
  ),
  sun: (
    <>
      <circle cx={8} cy={8} r={2.75} />
      <path d="M8 1.75V2.75M8 13.25V14.25M1.75 8H2.75M13.25 8H14.25M3.6 3.6L4.3 4.3M11.7 11.7L12.4 12.4M12.4 3.6L11.7 4.3M4.3 11.7L3.6 12.4" />
    </>
  ),
  moon: <path d="M13.25 9.4A5.6 5.6 0 0 1 6.6 2.75A5.6 5.6 0 1 0 13.25 9.4Z" />,
};

export type IconName = keyof typeof GLYPHS;

export const ICON_NAMES = Object.keys(GLYPHS) as IconName[];

interface IconProps {
  name: IconName;
  size?: number;
  /** Only for an icon that stands alone. An icon beside a label stays silent. */
  label?: string;
}

/**
 * Draws one icon in the current text colour.
 * @param props - Icon name, size and optional spoken label
 * @returns Inline SVG
 */
export function Icon({ name, size = 16, label }: IconProps): React.ReactElement {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.35}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {GLYPHS[name]}
    </svg>
  );
}
