/**
 * @file parts.ts
 * @description The parts DigiSim offers, in the groups in which the tray shows them.
 */

export interface Part {
  /** Node type. */
  type: string;
  /** Short name under the drawing. */
  name: string;
  /** Full name. */
  title: string;
  /** Name of a new one on the canvas. The title when left out. */
  label?: string;
  /** What it does, in a sentence or two. */
  about: string;
  /** Other words people may type for it. */
  keywords: string;
}

export const PART_GROUPS: { title: string; parts: Part[] }[] = [
  {
    title: 'Power',
    parts: [
      { type: 'vdd', name: 'VDD', title: 'VDD', about: 'The supply. Whatever you join to it reads 1. Starts at 5 V.', keywords: 'vcc power rail supply' },
      { type: 'ground', name: 'GND', title: 'Ground', about: 'Whatever you join to it reads 0.', keywords: 'gnd 0v vss reference earth zero' },
      { type: 'vsource', name: 'Source', title: 'Voltage source', label: 'Voltage Source', about: 'A battery with both ends free. Starts at 5 V.', keywords: 'dc battery supply power 5v' },
      { type: 'clockSource', name: 'Clock', title: 'Clock', about: 'Switches between 0 and 1 by itself, for as long as the circuit runs.', keywords: 'clk pulse oscillator generator frequency' },
    ],
  },
  {
    title: 'Transistors',
    parts: [
      { type: 'nmos', name: 'NMOS', title: 'NMOS transistor', label: 'NMOS', about: 'A switch opened by its gate. Gate at 1 joins drain and source.', keywords: 'nmos fet mosfet switch silicon' },
      { type: 'pmos', name: 'PMOS', title: 'PMOS transistor', label: 'PMOS', about: 'The opposite switch. Gate at 0 joins source and drain.', keywords: 'pmos fet mosfet pullup silicon' },
      { type: 'bjtNpn', name: 'NPN', title: 'NPN transistor', label: 'NPN BJT', about: 'A switch opened by its base. A current into the base joins collector and emitter.', keywords: 'bjt npn bipolar mirror' },
      { type: 'bjtPnp', name: 'PNP', title: 'PNP transistor', label: 'PNP BJT', about: 'The opposite of the NPN. A current out of the base joins emitter and collector.', keywords: 'bjt pnp bipolar mirror' },
    ],
  },
  {
    title: 'In and out',
    parts: [
      { type: 'input', name: 'Input', title: 'Input', about: 'A two-way switch. Click it on the canvas to send 0 or 1.', keywords: 'switch logic digital bit toggle source' },
      { type: 'output', name: 'Output', title: 'Output', about: 'A lamp. It lights when its wire is 1.', keywords: 'lamp probe led logic digital state' },
    ],
  },
  {
    title: 'Passives',
    parts: [
      { type: 'resistor', name: 'Resistor', title: 'Resistor', about: 'Holds current back. Its colour bands spell its value, 220 Ω to start with.', keywords: 'r ohm passive load divider' },
      { type: 'capacitor', name: 'Capacitor', title: 'Capacitor', about: 'Stores charge between two plates. Starts at 10 pF.', keywords: 'cap c farad filter passive' },
      { type: 'inductor', name: 'Inductor', title: 'Inductor', about: 'A coil. It pushes back when the current changes. Starts at 100 nH.', keywords: 'coil l henry choke rf passive' },
      { type: 'potentiometer', name: 'Pot', title: 'Potentiometer', about: 'A resistor with a knob: the middle pin slides from one end to the other.', keywords: 'pot variable resistor wiper 10k' },
      { type: 'led', name: 'LED', title: 'LED', about: 'Lights when current flows from its left side to its right side.', keywords: 'diode light indicator' },
      { type: 'analogSwitch', name: 'Switch', title: 'Switch', about: 'Joins two wires by hand. Click it on the canvas to open or close it.', keywords: 'spst toggle contact button' },
    ],
  },
  {
    title: 'Ready-made',
    parts: [
      { type: 'subckt', name: 'Cell', title: 'Ready-made cell', label: 'Sub-Circuit Block', about: 'A chip with a known circuit inside, to open and look at. Starts as an inverter.', keywords: 'sub-circuit block subckt hierarchy module inverter' },
    ],
  },
];

const TITLES = new Map(PART_GROUPS.flatMap(({ parts }) => parts.map(({ type, title }) => [type, title])));

/** Full name of a kind of part, when it is one that DigiSim offers. */
export const titleOf = (type: string | undefined): string | undefined => TITLES.get(type ?? '');
