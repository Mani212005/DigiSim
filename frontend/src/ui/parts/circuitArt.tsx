/**
 * @file circuitArt.tsx
 * @description How each part looks on the canvas, as a symbol and as the real thing. Both are drawn
 * around the same pins, so changing between them never moves a wire. A lead is the line from a pin to
 * the body and takes the colour of what the pin carries; the body does not.
 */

import React from 'react';
import type { NodeData } from '../../types';
import { capacitorCode, DRAWINGS } from './RealPart';
import { BODY, CERAMIC, DARK, INK, LIVE, METAL, PAPER, PLUS_END, SHADE } from './realColours';

export type Side = 'left' | 'right' | 'top' | 'bottom';

export interface ArtPin {
  /** Electrical terminal; empty for the one unnamed pin of a gate, an Input or an Output. */
  terminal: string;
  at: [x: number, y: number];
  side: Side;
  /** Pins of logic parts go one way. Others can start and end a wire. */
  way?: 'in' | 'out';
}

interface Drawing {
  /** Line from each pin to the body. */
  leads: Record<string, string>;
  body: (data: NodeData) => React.ReactElement;
}

export interface CircuitArt {
  size: [width: number, height: number];
  pins: ArtPin[];
  symbol: Drawing;
  /** Left out where there is no real thing: it then stays a symbol. */
  real?: Drawing;
  /** Where the name and the value stand: above and below, to the right, or within the box of a gate. */
  words: 'around' | 'beside' | 'inside';
}

type Shape = [x: number, y: number, width: number, height: number];

function Rect({ at: [x, y, width, height], fill = METAL, radius = 1, className }: { at: Shape; fill?: string; radius?: number; className?: string }): React.ReactElement {
  return <rect x={x} y={y} width={width} height={height} rx={radius} fill={fill} className={className} />;
}

function Text({ x, y, size, fill = INK, children }: { x: number; y: number; size: number; fill?: string; children: string }): React.ReactElement {
  return (
    <text x={x} y={y} fontSize={size} fill={fill} stroke="none" textAnchor="middle" fontWeight={600}>
      {children}
    </text>
  );
}

/** A part with a pin at each end, 48 wide. */
const twoPins = (first: string, second: string, y: number): ArtPin[] => [
  { terminal: first, at: [0, y], side: 'left' },
  { terminal: second, at: [48, y], side: 'right' },
];

/** The drawing from the tray, made to fit between the pins of a part that is 48 wide. */
const fromTray = (type: string): Drawing => ({
  leads: {},
  body: (data) => <g transform="translate(-2.2 -0.7) scale(0.262)">{DRAWINGS[type](data)}</g>,
});

const MOS_BODY = <path className="art__plate" d="M16 14V40" />;
const MOS_CHANNEL = <path className="art__channel" d="M22 10V44" />;
const BULK = <path className="art__bulk" d="M34 27H23M28 24L23 27L28 30" />;

/** Seen from above: the gate on the left, the ways in and out on top and below, a bar that shows whether it conducts. */
const realMos = (top: string, bottom: string, name: string): Drawing => ({
  leads: { g: 'M0 27H7', [top]: 'M34 0V9', [bottom]: 'M34 45V54' },
  body: () => (
    <>
      <Rect at={[5, 24, 6, 6]} />
      <Rect at={[31, 7, 6, 8]} />
      <Rect at={[31, 39, 6, 8]} />
      <Rect at={[8, 12, 33, 30]} fill={BODY} radius={3} />
      <Rect at={[8.6, 37.5, 31.8, 4]} fill={SHADE} radius={2} className="art__flat" />
      <Text x={21} y={29} size={7.5}>{name}</Text>
      <path className="art__channel" d="M36.5 17V34" />
    </>
  ),
});

const realBjt = (top: string, right: string, name: string): Drawing => ({
  leads: { b: 'M0 21H12', [top]: 'M34 0V9', [right]: 'M34 34V38H48' },
  body: () => (
    <>
      <path fill={BODY} d="M11 5H25A16 16 0 0 1 25 37H11Z" />
      <Text x={24} y={24} size={8}>{name}</Text>
    </>
  ),
});

/* Gates: two inputs on the left, one output on the right, in a box of 92 by 89. */
const GATE_SIZE: CircuitArt['size'] = [92, 89];
const OUT: ArtPin = { terminal: '', at: [92, 44.5], side: 'right', way: 'out' };
const IN_A: ArtPin = { terminal: 'a', at: [0, 27.6], side: 'left', way: 'in' };
const IN_B: ArtPin = { terminal: 'b', at: [0, 61.4], side: 'left', way: 'in' };

/**
 * A gate.
 * @param body - Its outline
 * @param from - Where the input leads end
 * @param to - Where the output lead starts
 * @param chip - Number printed on the chip that holds such gates
 * @param bubble - Turns the result around
 */
function gate(body: string, from: number, to: number, chip: string, bubble = false): CircuitArt {
  const pins = [IN_A, IN_B, OUT];
  return {
    size: GATE_SIZE,
    pins,
    words: 'inside',
    symbol: {
      leads: { a: `M0 27.6H${from}`, b: `M0 61.4H${from}`, '': `M${to + (bubble ? 9 : 0)} 44.5H92` },
      body: () => (
        <>
          <path d={body} />
          {bubble && <circle cx={to + 4.5} cy={44.5} r={4.5} />}
        </>
      ),
    },
    real: realChip(pins, chip),
  };
}

function realChip(pins: ArtPin[], chip: string): Drawing {
  return {
    leads: Object.fromEntries(pins.map(({ terminal, at: [x, y] }) => [terminal, x === 0 ? `M0 ${y}H14` : `M78 ${y}H92`])),
    body: () => (
      <>
        {pins.map(({ terminal, at: [x, y] }) => <Rect key={terminal} at={[x === 0 ? 11 : 73, y - 4, 8, 8]} />)}
        <Rect at={[17, 16, 58, 57]} fill={BODY} radius={5} />
        <Rect at={[17.6, 66, 56.8, 6.4]} fill={SHADE} radius={3} className="art__flat" />
        <path fill={SHADE} d="M40 16a6 6 0 0 0 12 0" />
        <circle cx={25} cy={24} r={1.8} fill={INK} stroke="none" />
        <Text x={46} y={49} size={13}>{chip}</Text>
      </>
    ),
  };
}

const NOT_PINS: ArtPin[] = [{ terminal: 'a', at: [0, 44.5], side: 'left', way: 'in' }, OUT];

export const CIRCUIT_ART: Record<string, CircuitArt> = {
  vdd: {
    size: [30, 20],
    pins: [{ terminal: 'vdd', at: [15, 20], side: 'bottom' }],
    words: 'beside',
    symbol: { leads: { vdd: 'M15 20V2' }, body: () => <path d="M4 2H26" /> },
    real: {
      leads: { vdd: 'M15 20V12' },
      body: () => (
        <>
          <Rect at={[2, -3, 26, 16]} fill={LIVE} radius={3.5} />
          <Text x={15} y={9} size={11} fill={PAPER}>+</Text>
        </>
      ),
    },
  },
  ground: {
    size: [30, 24],
    pins: [{ terminal: 'gnd', at: [15, 0], side: 'top' }],
    words: 'beside',
    symbol: { leads: { gnd: 'M15 0V9' }, body: () => <path d="M3 9H27M8 15H22M12 21H18" /> },
    real: {
      leads: { gnd: 'M15 0V8' },
      body: () => (
        <>
          <Rect at={[1, 8, 28, 15]} fill={DARK} radius={3.5} />
          <Text x={15} y={18.5} size={8} fill={PAPER}>GND</Text>
        </>
      ),
    },
  },
  vsource: {
    size: [48, 30],
    pins: twoPins('pos', 'neg', 15),
    words: 'around',
    symbol: {
      leads: { pos: 'M0 15H19', neg: 'M28 15H48' },
      body: () => (
        <>
          <path d="M19 4V26M10 7H15M12.5 4.5V9.5" />
          <path className="art__plate" d="M28 10V20" />
        </>
      ),
    },
    real: {
      leads: { pos: 'M0 15H7', neg: 'M41 15H48' },
      body: ({ param = 5 }) => (
        <>
          <Rect at={[5, 12, 5, 6]} />
          <Rect at={[8, 8, 33, 14]} fill={BODY} radius={2.5} />
          <path fill={PLUS_END} d="M17.5 8H10.5A2.5 2.5 0 0 0 8 10.5V19.5A2.5 2.5 0 0 0 10.5 22H17.5Z" />
          <path d="M10.8 15H14.8M12.8 13V17" />
          <Text x={29.5} y={17.4} size={6.5}>{`${param} V`}</Text>
        </>
      ),
    },
  },
  clockSource: {
    size: [48, 30],
    pins: [
      { terminal: 'clk', at: [48, 15], side: 'right' },
      { terminal: 'gnd', at: [0, 15], side: 'left' },
    ],
    words: 'around',
    symbol: {
      leads: { clk: 'M36 15H48', gnd: 'M0 15H12' },
      body: () => (
        <>
          <circle cx={24} cy={15} r={12} />
          <path d="M17 19V11H24V19H31V11" />
        </>
      ),
    },
    real: {
      leads: { clk: 'M40 15H48', gnd: 'M0 15H8' },
      body: () => (
        <>
          <Rect at={[7, 5, 34, 20]} fill={SHADE} radius={10} />
          <Rect at={[9.5, 7, 29, 15]} radius={7.5} />
          <path d="M17 18V11H22V18H27V11H32" />
        </>
      ),
    },
  },
  port: {
    size: [36, 20],
    pins: [{ terminal: 'port', at: [36, 10], side: 'right' }],
    words: 'around',
    symbol: { leads: { port: 'M35 10H36' }, body: () => <path d="M8 2H28L35 10L28 18H8L1 10Z" /> },
  },
  resistor: {
    size: [48, 30],
    pins: twoPins('a', 'b', 15),
    words: 'around',
    symbol: { leads: { a: 'M0 15H9', b: 'M39 15H48' }, body: () => <path d="M9 15L11.5 8L16.5 22L21.5 8L26.5 22L31.5 8L36.5 22L39 15" /> },
    real: fromTray('resistor'),
  },
  capacitor: {
    size: [48, 30],
    pins: twoPins('a', 'b', 15),
    words: 'around',
    symbol: { leads: { a: 'M0 15H20', b: 'M28 15H48' }, body: () => <path className="art__plate" d="M20 5V25M28 5V25" /> },
    real: {
      leads: { a: 'M0 15H12', b: 'M36 15H48' },
      body: ({ param = 10 }) => (
        <>
          <ellipse cx={24} cy={15} rx={13} ry={11.5} fill={CERAMIC} />
          <Text x={24} y={17.8} size={8}>{capacitorCode(param)}</Text>
        </>
      ),
    },
  },
  inductor: {
    size: [48, 30],
    pins: twoPins('a', 'b', 15),
    words: 'around',
    symbol: { leads: { a: 'M0 15H8', b: 'M40 15H48' }, body: () => <path d="M8 15a4 4 0 0 1 8 0a4 4 0 0 1 8 0a4 4 0 0 1 8 0a4 4 0 0 1 8 0" /> },
    real: fromTray('inductor'),
  },
  led: {
    size: [48, 38],
    pins: twoPins('anode', 'cathode', 19),
    words: 'around',
    symbol: {
      leads: { anode: 'M0 19H14', cathode: 'M29 19H48' },
      body: () => (
        <>
          <path className="art__lens" d="M14 10V28L29 19Z" />
          <path d="M29 10V28M24 7L30 1M27 1H30V4M31 10L37 4M34 4H37V7" />
        </>
      ),
    },
    real: {
      leads: { anode: 'M0 19H14', cathode: 'M34 19H48' },
      body: () => (
        <>
          <circle className="art__lens" cx={24} cy={19} r={11} fill={PAPER} />
          <path d="M32 12.5V25.5" />
          <circle cx={24} cy={19} r={4.5} />
        </>
      ),
    },
  },
  analogSwitch: {
    size: [48, 38],
    pins: twoPins('a', 'b', 19),
    words: 'around',
    symbol: {
      leads: { a: 'M0 19H13', b: 'M35 19H48' },
      body: () => (
        <>
          <path className="art__arm" d="M15.5 19H32.5" />
          <circle cx={15.5} cy={19} r={2.5} />
          <circle cx={32.5} cy={19} r={2.5} />
        </>
      ),
    },
    real: {
      leads: { a: 'M0 19H9', b: 'M39 19H48' },
      body: () => (
        <>
          <Rect at={[8, 10, 32, 18]} radius={3} />
          <Rect at={[12, 15, 24, 8]} fill={DARK} radius={1.5} />
          <Rect at={[12, 12.5, 12, 13]} fill={PAPER} radius={2} className="art__slide" />
        </>
      ),
    },
  },
  potentiometer: {
    size: [48, 40],
    pins: twoPins('a', 'b', 20),
    words: 'around',
    symbol: {
      leads: { a: 'M0 20H9', b: 'M39 20H48' },
      body: ({ percent = 50 }) => (
        <>
          <path d="M9 20L11.5 13L16.5 27L21.5 13L26.5 27L31.5 13L36.5 27L39 20" />
          <path className="art__wiper" style={{ transform: `translateX(${(percent - 50) * 0.26}px)` }} d="M24 1V9M20.5 6L24 10L27.5 6" />
        </>
      ),
    },
    real: {
      leads: { a: 'M0 20H11', b: 'M37 20H48' },
      body: ({ percent = 50 }) => (
        <>
          <Rect at={[10, 5, 28, 30]} fill={CERAMIC} radius={3} />
          <circle cx={24} cy={20} r={10} fill={METAL} />
          <g transform={`rotate(${-135 + percent * 2.7} 24 20)`}>
            <Rect at={[22.2, 11.5, 3.6, 17]} fill={PAPER} />
          </g>
        </>
      ),
    },
  },
  nmos: {
    size: [44, 54],
    pins: [
      { terminal: 'd', at: [34, 0], side: 'top' },
      { terminal: 'g', at: [0, 27], side: 'left' },
      { terminal: 's', at: [34, 54], side: 'bottom' },
      { terminal: 'b', at: [34, 27], side: 'right' },
    ],
    words: 'beside',
    symbol: {
      leads: { g: 'M0 27H16', d: 'M22 15H34V0', s: 'M22 39H34V54' },
      body: () => <>{MOS_BODY}{MOS_CHANNEL}{BULK}</>,
    },
    real: realMos('d', 's', 'NMOS'),
  },
  pmos: {
    size: [44, 54],
    pins: [
      { terminal: 's', at: [34, 0], side: 'top' },
      { terminal: 'g', at: [0, 27], side: 'left' },
      { terminal: 'd', at: [34, 54], side: 'bottom' },
      { terminal: 'b', at: [34, 27], side: 'right' },
    ],
    words: 'beside',
    symbol: {
      leads: { g: 'M0 27H9.4', s: 'M22 15H34V0', d: 'M22 39H34V54' },
      body: () => <>{MOS_BODY}<circle cx={12.4} cy={27} r={3} />{MOS_CHANNEL}{BULK}</>,
    },
    real: realMos('s', 'd', 'PMOS'),
  },
  bjtNpn: {
    size: [48, 42],
    pins: [
      { terminal: 'b', at: [0, 21], side: 'left' },
      { terminal: 'c', at: [34, 0], side: 'top' },
      { terminal: 'e', at: [48, 38], side: 'right' },
    ],
    words: 'beside',
    symbol: {
      leads: { b: 'M0 21H16', c: 'M16 16L34 8V0', e: 'M16 26L34 38H48' },
      body: () => (
        <>
          <path className="art__plate" d="M16 8V34" />
          <path className="art__solid" d="M31 36L23.4 34.8L27 29.4Z" />
        </>
      ),
    },
    real: realBjt('c', 'e', 'NPN'),
  },
  bjtPnp: {
    size: [48, 42],
    pins: [
      { terminal: 'b', at: [0, 21], side: 'left' },
      { terminal: 'c', at: [48, 38], side: 'right' },
      { terminal: 'e', at: [34, 0], side: 'top' },
    ],
    words: 'beside',
    symbol: {
      leads: { b: 'M0 21H16', c: 'M16 26L34 38H48', e: 'M16 16L34 8V0' },
      body: () => (
        <>
          <path className="art__plate" d="M16 8V34" />
          <path className="art__solid" d="M18.5 14.9L26.2 14.9L23.6 9.1Z" />
        </>
      ),
    },
    real: realBjt('e', 'c', 'PNP'),
  },
  andGate: gate('M20 20H46A24.5 24.5 0 0 1 46 69H20Z', 20, 70.5, '7408'),
  nandGate: gate('M16 20H41A24.5 24.5 0 0 1 41 69H16Z', 16, 65.5, '7400', true),
  orGate: gate('M15 20C27 34 27 55 15 69C41 69 60 61 73 44.5C60 28 41 20 15 20Z', 20.5, 73, '7432'),
  norGate: gate('M12 20C24 34 24 55 12 69C37 69 55 61 67 44.5C55 28 37 20 12 20Z', 17.5, 67, '7402', true),
  xorGate: gate('M11 20C23 34 23 55 11 69M19 20C31 34 31 55 19 69C43 69 62 61 74 44.5C62 28 43 20 19 20Z', 16.5, 74, '7486'),
  xnorGate: gate('M8 20C20 34 20 55 8 69M16 20C28 34 28 55 16 69C39 69 57 61 68 44.5C57 28 39 20 16 20Z', 13.5, 68, '74266', true),
  notGate: {
    size: GATE_SIZE,
    pins: NOT_PINS,
    words: 'inside',
    symbol: {
      leads: { a: 'M0 44.5H20', '': 'M74 44.5H92' },
      body: () => (
        <>
          <path d="M20 21V68L65 44.5Z" />
          <circle cx={69.5} cy={44.5} r={4.5} />
        </>
      ),
    },
    real: realChip(NOT_PINS, '7404'),
  },
};
