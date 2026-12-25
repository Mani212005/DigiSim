/**
 * @file RealPart.tsx
 * @description Drawings of the parts as they look in your hand, on a 200 by 120 box: pale fills and
 * one line weight at every size. A value is drawn the way makers print it, as bands or a code.
 * Only a supply and a lit lamp may carry the colour of a live 1.
 */

import React from 'react';
import type { NodeData } from '../../types';
import './RealPart.css';

const INK = '#2a2d32';
const BODY = '#f1f2f4';
const SHADE = '#dfe3e7';
const METAL = '#e7eaed';
const DARK = '#3b3f46';
const PAPER = '#fdfdfd';
const LIVE = 'var(--signal-high)';
/** The resistor colour code, by digit. */
const BANDS = ['#3b3f46', '#8a5a3c', '#d2392e', '#ee7d22', '#f0c419', '#2f9a4c', '#2d6fd6', '#8a55c4', '#8b9099', '#fafafa'];
const GOLD = '#cfae4e';
const SILVER = '#b9bec6';

/** The values a drawing can show. */
type PartValues = Pick<NodeData, 'param' | 'closed' | 'percent' | 'label'> & { pins?: { length: number } };

/**
 * Split a value into the two digits and the power of ten that a maker prints on a part.
 * @param value - Value in the part's own unit
 * @returns First digit, second digit and power of ten
 */
export function twoDigits(value: number): [number, number, number] {
  if (!Number.isFinite(value) || value <= 0) return [0, 0, 0];
  let power = Math.floor(Math.log10(value)) - 1;
  let digits = Math.round(value / 10 ** power);
  if (digits === 100) {
    digits = 10;
    power += 1;
  }
  return [Math.floor(digits / 10), digits % 10, power];
}

/**
 * The three colours that spell a resistance.
 * @param ohms - Resistance
 * @returns First digit, second digit and multiplier band
 */
export function resistorBands(ohms: number): [string, string, string] {
  const [first, second, power] = twoDigits(ohms);
  const multiplier = power === -1 ? GOLD : power === -2 ? SILVER : BANDS[Math.max(0, Math.min(9, power))];
  return [BANDS[first], BANDS[second], multiplier];
}

/**
 * The figures printed on a small capacitor: two digits, then the number of zeros.
 * @param picofarads - Capacitance
 * @returns Printed code, such as 104 for 100 nF; below 10 pF the value itself
 */
export function capacitorCode(picofarads: number): string {
  if (picofarads < 10) return String(picofarads);
  return twoDigits(picofarads).join('');
}

interface BoxProps {
  at: [x: number, y: number, width: number, height: number];
  fill?: string;
  radius?: number;
}

function Box({ at: [x, y, width, height], fill = METAL, radius = 1 }: BoxProps): React.ReactElement {
  return <rect x={x} y={y} width={width} height={height} rx={radius} fill={fill} />;
}

/** A leg that points down, centred on x. */
function Leg({ x, y, length, width = 8 }: { x: number; y: number; length: number; width?: number }): React.ReactElement {
  return <Box at={[x - width / 2, y, width, length]} />;
}

function Print({ x = 100, y, size = 14, fill = INK, children }: { x?: number; y: number; size?: number; fill?: string; children: string }): React.ReactElement {
  return (
    <text x={x} y={y} fontSize={size} fill={fill} stroke="none" textAnchor="middle" fontWeight={600}>
      {children}
    </text>
  );
}

/** A power transistor with a metal tab. */
function PowerTransistor({ name }: { name: string }): React.ReactElement {
  return (
    <>
      {[78, 100, 122].map((x) => <Leg key={x} x={x} y={78} length={38} />)}
      <path fillRule="evenodd" fill={METAL} d="M69 6H131a3 3 0 0 1 3 3V40H66V9a3 3 0 0 1 3 -3ZM107 20a7 7 0 1 0 -14 0a7 7 0 1 0 14 0Z" />
      <Box at={[62, 34, 76, 46]} fill={BODY} radius={3} />
      <path fill={SHADE} stroke="none" d="M63 70H137V77a2 2 0 0 1 -2 2H65a2 2 0 0 1 -2 -2Z" />
      <Print y={60}>{name}</Print>
    </>
  );
}

/** A small round-topped transistor. */
function SmallTransistor({ name }: { name: string }): React.ReactElement {
  return (
    <>
      {[78, 100, 122].map((x) => <Leg key={x} x={x} y={68} length={48} />)}
      <path fill={BODY} d="M64 72V38C64 12 136 12 136 38V72Z" />
      <path fill={SHADE} stroke="none" d="M65 38C65 14 135 14 135 38C122 28 78 28 65 38Z" />
      <Print y={57} size={15}>{name}</Print>
    </>
  );
}

/** The binding post of a lab supply. */
function Post({ fill, name }: { fill: string; name: string }): React.ReactElement {
  return (
    <>
      <Box at={[93, 78, 14, 34]} />
      <path stroke="none" fill="#b9c0c8" d="M94 85H106V87H94ZM94 92H106V94H94ZM94 99H106V101H94Z" />
      <Box at={[72, 69, 56, 10]} radius={2} />
      <Box at={[74, 10, 52, 60]} fill={fill} radius={7} />
      <Print y={47} size={17} fill={PAPER}>{name}</Print>
    </>
  );
}

/** A chip seen from above: legs, a notch, the mark of pin 1 and its printed name. */
function Chip({ name, pins }: { name: string; pins: number }): React.ReactElement {
  const perSide = Math.max(3, Math.min(7, Math.ceil(pins / 2)));
  const width = perSide * 24 + 20;
  const left = 100 - width / 2;
  const printed = name.length > perSide * 3 + 1 ? `${name.slice(0, perSide * 3)}.` : name;
  return (
    <>
      {Array.from({ length: perSide }, (_, i) => left + 22 + i * 24).map((x) => (
        <React.Fragment key={x}>
          <Leg x={x} y={14} length={18} width={10} />
          <Leg x={x} y={88} length={18} width={10} />
        </React.Fragment>
      ))}
      <Box at={[left, 28, width, 64]} fill={BODY} radius={5} />
      <path fill={SHADE} stroke="none" d={`M${left + 1} 82H${left + width - 1}V87a4 4 0 0 1 -4 4H${left + 5}a4 4 0 0 1 -4 -4Z`} />
      <path fill={SHADE} d={`M${left} 50a10 10 0 0 1 0 20`} />
      <circle cx={left + 13} cy={80} r={2.6} fill={INK} stroke="none" />
      <Print x={104} y={65} size={printed.length > perSide * 2 ? 11 : 14}>{printed}</Print>
    </>
  );
}

const RESISTOR_BODY = 'M54 42C47 42 45 46 45 52V68C45 74 47 78 54 78H64C70 78 70 74 76 74H124C130 74 130 78 136 78H146C153 78 155 74 155 68V52C155 46 153 42 146 42H136C130 42 130 46 124 46H76C70 46 70 42 64 42Z';

function Resistor({ ohms }: { ohms: number }): React.ReactElement {
  const [first, second, multiplier] = resistorBands(ohms);
  return (
    <>
      <Box at={[8, 57, 184, 6]} />
      <g stroke="none">
        <path fill="#f5ead8" d={RESISTOR_BODY} />
        <path fill="#e6d5b8" d="M46 66H154V70C153 75 151 78 146 78H136C130 78 130 74 124 74H76C70 74 70 78 64 78H54C49 78 47 75 46 70Z" />
        <Box at={[55, 42, 9, 36]} fill={first} radius={0} />
        <Box at={[82, 46, 9, 28]} fill={second} radius={0} />
        <Box at={[99, 46, 9, 28]} fill={multiplier} radius={0} />
        <Box at={[137, 42, 8, 36]} fill={GOLD} radius={0} />
      </g>
      <path fill="none" d={RESISTOR_BODY} />
    </>
  );
}

/** The chip each ready-made gate comes in. */
const GATE_CHIPS: Record<string, string> = {
  andGate: '7408', orGate: '7432', notGate: '7404', nandGate: '7400', norGate: '7402', xorGate: '7486', xnorGate: '74266',
};

const DRAWINGS: Record<string, (values: PartValues) => React.ReactElement> = {
  resistor: ({ param = 220 }) => <Resistor ohms={param} />,
  capacitor: ({ param = 10 }) => (
    <>
      <Leg x={84} y={70} length={46} width={7} />
      <Leg x={116} y={70} length={46} width={7} />
      <ellipse cx={100} cy={45} rx={42} ry={36} fill="#d5e4f8" />
      <path fill="#b9d0ef" stroke="none" d="M60 55A42 36 0 0 0 140 55A50 30 0 0 1 60 55Z" />
      <Print y={51} size={19}>{capacitorCode(param)}</Print>
    </>
  ),
  inductor: () => (
    <>
      <Box at={[8, 57, 184, 6]} />
      <Box at={[46, 43, 108, 34]} radius={8} />
      {Array.from({ length: 8 }, (_, i) => <Box key={i} at={[55 + i * 11.6, 36, 9, 48]} fill="#eccbb0" radius={4.5} />)}
    </>
  ),
  led: () => (
    <>
      <Leg x={88} y={74} length={44} width={7} />
      <Leg x={112} y={74} length={34} width={7} />
      <path className="real-part__lens" fill={PAPER} d="M74 68V38A26 26 0 0 1 126 38V68Z" />
      <path fill="none" d="M90 66V52H98L104 46V66M112 66V46H106" />
      <rect className="real-part__lens" x={69} y={66} width={62} height={10} rx={2} fill={PAPER} />
    </>
  ),
  analogSwitch: ({ closed }) => (
    <>
      {[70, 100, 130].map((x) => <Leg key={x} x={x} y={76} length={34} />)}
      <Box at={[48, 42, 104, 38]} radius={4} />
      <Box at={[64, 52, 72, 18]} fill={DARK} radius={2} />
      <g className="real-part__slide" transform={`translate(${closed ? 100 : 68} 26)`}>
        <Box at={[0, 0, 32, 42]} fill={PAPER} radius={4} />
        <path fill="none" d="M11 8V34M21 8V34" />
      </g>
    </>
  ),
  potentiometer: ({ percent = 50 }) => (
    <>
      {[78, 100, 122].map((x) => <Leg key={x} x={x} y={84} length={32} />)}
      <Box at={[58, 12, 84, 78]} fill="#d5e4f8" radius={6} />
      <circle cx={100} cy={50} r={29} fill={METAL} />
      <g transform={`rotate(${-135 + percent * 2.7} 100 50)`}>
        <Box at={[95, 26, 10, 48]} fill={PAPER} radius={3} />
        <circle cx={100} cy={32} r={2.6} fill={INK} stroke="none" />
      </g>
    </>
  ),
  nmos: () => <PowerTransistor name="NMOS" />,
  pmos: () => <PowerTransistor name="PMOS" />,
  bjtNpn: () => <SmallTransistor name="NPN" />,
  bjtPnp: () => <SmallTransistor name="PNP" />,
  vdd: () => <Post fill={LIVE} name="+" />,
  ground: () => <Post fill={DARK} name="GND" />,
  vsource: ({ param = 5 }) => (
    <>
      <Box at={[8, 57, 28, 6]} />
      <Box at={[164, 57, 28, 6]} />
      <Box at={[154, 49, 11, 22]} radius={2} />
      <Box at={[34, 36, 121, 48]} fill={BODY} radius={6} />
      <path fill="#fbe08c" d="M116 36H149A6 6 0 0 1 155 42V78A6 6 0 0 1 149 84H116Z" />
      <path fill="none" d="M129 60H143M136 53V67" />
      <Print x={75} y={65} size={16}>{`${param} V`}</Print>
    </>
  ),
  clockSource: () => (
    <>
      <Leg x={74} y={72} length={40} width={7} />
      <Leg x={126} y={72} length={40} width={7} />
      <Box at={[38, 24, 124, 52]} fill={SHADE} radius={26} />
      <Box at={[46, 28, 108, 40]} radius={20} />
      <path fill="none" d="M82 56V40H94V56H106V40H118V56" />
    </>
  ),
  input: () => (
    <>
      {[82, 100, 118].map((x) => <Leg key={x} x={x} y={88} length={28} width={7} />)}
      <path className="real-part__lever" fill={PAPER} d="M95 52L80 16A6 6 0 0 1 91 11.5L106 48Z" />
      <Box at={[89, 44, 22, 18]} radius={2} />
      <Box at={[68, 60, 64, 30]} fill={BODY} radius={4} />
    </>
  ),
  output: () => (
    <>
      <Box at={[94, 92, 12, 20]} />
      <Box at={[84, 66, 32, 28]} radius={3} />
      <path fill="none" d="M84 75L116 79M84 83L116 87" />
      <circle className="real-part__lens" cx={100} cy={40} r={30} fill={PAPER} />
      <path fill="none" d="M92 67V50L88 38L96 44L100 36L104 44L112 38L108 50V67" />
    </>
  ),
  port: () => (
    <>
      <Box at={[40, 56, 120, 8]} />
      <Box at={[84, 40, 32, 40]} fill={DARK} radius={3} />
    </>
  ),
};

/** Every node type with its own drawing. Any other type is drawn as a chip. */
export const REAL_PART_TYPES = Object.keys(DRAWINGS);

interface RealPartProps {
  /** Node type. */
  type: string;
  values?: PartValues;
  /** The lamp or LED is on. */
  lit?: boolean;
}

/**
 * Draws one real part, sized by its container. The part's name must be written beside it.
 * @param props - Node type, its values and whether it is lit
 * @returns Inline SVG, hidden from screen readers
 */
export function RealPart({ type, values = { label: '' }, lit = false }: RealPartProps): React.ReactElement {
  const draw = Object.prototype.hasOwnProperty.call(DRAWINGS, type) ? DRAWINGS[type] : null;
  return (
    <svg className={`real-part${lit ? ' real-part--lit' : ''}`} viewBox="0 0 200 120" stroke={INK} aria-hidden>
      {draw ? draw(values) : <Chip name={GATE_CHIPS[type] ?? values.label} pins={GATE_CHIPS[type] ? 14 : values.pins?.length ?? 6} />}
    </svg>
  );
}
