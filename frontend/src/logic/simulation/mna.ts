/**
 * @file mna.ts
 * @description Analog-lite DC solver — modified nodal analysis over one analog
 * island. Electrical nets are built with union-find over component terminals
 * (edges are electrically undirected), stamped into a dense conductance
 * matrix (resistors, switches, potentiometers, voltage sources), and solved
 * with Gaussian elimination + partial pivoting. LEDs use a piecewise-linear
 * Vf model chosen by a short Newton-style iteration (segment selection until
 * stable); MOSFETs are linearised around the last solution until the voltages
 * settle. An island that has no unique answer, does not settle or holds a part
 * without a model is reported as unsolved, never answered with a guess. Hardware boards participate via pin stubs (S3): GND pins join the
 * reference net, power pins and configured GPIO pins stamp as Norton sources,
 * blink pins follow the sim clock, and PWM pins are solved twice (on/off)
 * with outputs combined by duty — exact time-averaging for square waves.
 * Explicit non-goals: AC/transient analysis, firmware emulation.
 */

import type { AnalogOutputs, DigiEdge, DigiNode, LibraryPin, MosfetOutputs, PinConfig, TechNode } from '../../types';
import { PDKManager } from '../pdk/PDKManager';
import { CellRegistry } from '../hierarchy/CellRegistry';
import { isOnAt } from './clocks';
import { isSupply, supplyConflict, supplyVolts } from '../wiring/supplies';

/** LED piecewise model: off below VF, then a resistive segment. */
const LED_VF = 1.9;
const LED_R_ON = 8;
/** LED display calibration: full brightness at this forward current. */
const LED_FULL_A = 0.012;
/** Above this forward current the LED is flagged as overdriven. */
const LED_MAX_A = 0.025;
/** Closed-switch series resistance. */
const SWITCH_R_ON = 0.01;
/** GPIO output impedance (Norton source resistance for driven pins). */
const GPIO_R = 40;
/** Board power-rail internal resistance. */
const RAIL_R = 1;
/** Leak from every net to reference so floating sub-nets stay solvable. */
export const G_MIN = 1e-12;
/** Newton steps allowed: LED segments settle in a few, MOSFETs need more. */
const MAX_NEWTON_ITERATIONS = 200;
/** MOSFET islands are settled once no net moves more than this (volts). */
const SETTLED_V = 1e-9;
/** Largest voltage change per Newton step, so MOSFETs cannot overshoot (volts). */
const MAX_STEP_V = 0.5;
/**
 * A second attempt, for a circuit whose steps go round in circles, such as a latch just when it has to
 * flip. Every net is held where it was by this conductance (siemens), as by a capacitor, so the voltages
 * drift like those of the real circuit. After some steps the hold fades until it is gone.
 */
const HOLD_G = 1e-2;
const HOLD_STEPS = 60;
const HOLD_FADE = 0.7;
/** Newton steps with a hold, until it is smaller than G_MIN. */
const HELD_STEPS = HOLD_STEPS + Math.ceil(Math.log(G_MIN / HOLD_G) / Math.log(HOLD_FADE));
/** Voltage nudge used to measure a MOSFET's conductances (volts). */
const SLOPE_V = 1e-6;

/** Default part parameters when the node carries none. */
const DEFAULT_VSOURCE_V = 5;
const DEFAULT_RESISTOR_OHMS = 220;
const DEFAULT_POT_OHMS = 10000;
const DEFAULT_LOGIC_V = 3.3;

/** Terminal names per analog node type (index 0 = 'a' side, 1 = 'b' side). */
const TERMINALS: Record<string, string[]> = {
  vsource: ['pos', 'neg'],
  vdd: ['vdd'],
  resistor: ['a', 'b'],
  led: ['anode', 'cathode'],
  analogSwitch: ['a', 'b'],
  potentiometer: ['a', 'b'],
  ground: ['gnd'],
  port: ['port'],
  output: ['a'],
  driver: ['out'],
  nmos: ['d', 'g', 's', 'b'],
  pmos: ['s', 'g', 'd', 'b'],
};

/**
 * Terminal names for one node — static per analog type, the pin map for
 * hardware boards.
 *
 * @param node - Analog part or hardware board node
 * @returns Terminal name list
 */
export function terminalsOfNode(node: DigiNode): readonly string[] {
  if (node.type === 'hardware') {
    return (node.data.pins ?? []).map((pin) => pin.name);
  }
  if (node.type === 'subckt') {
    const cellDef = CellRegistry.getCell(node.data.cellName || 'INVERTER');
    if (cellDef) return cellDef.ports.map((p) => p.name);
    return ['in', 'out', 'vdd', 'vss'];
  }
  return TERMINALS[node.type ?? ''] ?? ['a', 'b'];
}

/** A gate, Input or clock as the analog side sees it: `param` volts to ground, like a board's pin. */
export const DRIVER = 'driver';

/** Net that supply symbols return to, whether or not a ground symbol is drawn. */
const IMPLICIT_GROUND = 'ground';

/** An ideal voltage between two terminals. */
interface Source {
  pos: string;
  neg: string;
  volts: number;
  /** Symbols that make up this source; several when supply symbols are wired together. */
  nodeIds: string[];
}

/** Voltages at a MOSFET's terminals. */
interface FetVoltages {
  d: number;
  g: number;
  s: number;
  b: number;
}

/**
 * Operating point of a MOSFET, whichever way round it conducts. The device is
 * symmetric, so with the drain on the source side the two swap roles.
 *
 * @param node - NMOS or PMOS node
 * @param v - Terminal voltages
 * @param rail - Volts of the circuit's supply symbol, for the automatic bulk of a PMOS; without one it is at the source
 * @returns The PDK model's outputs and the signed drain-to-source current
 */
function fetOperatingPoint(node: DigiNode, v: FetVoltages, rail: number | undefined): { op: MosfetOutputs; amps: number } {
  const type = node.type === 'pmos' ? 'pmos' : 'nmos';
  const isNmos = type === 'nmos';
  const techNode: TechNode = node.data.techNode ?? '180nm';
  const model = PDKManager.getModelCard(techNode, type);
  const isAutomatic = node.data.autoBulk !== false && v.b === 0 && !isNmos;
  const bulk = isAutomatic ? rail ?? Math.max(v.s, v.d) : v.b;
  const reversed = isNmos ? v.d < v.s : v.d > v.s;
  const op = PDKManager.calculateOperatingRegion(
    type,
    model,
    node.data.width ?? (isNmos ? 1.2 : 2.4),
    node.data.length ?? 0.18,
    node.data.nf ?? 1,
    reversed ? v.s : v.d,
    v.g,
    reversed ? v.d : v.s,
    bulk
  );
  return { op, amps: isNmos === reversed ? -op.ids : op.ids };
}

/** How one board pin behaves electrically. */
interface PinDrive {
  volts: number;
  ohms: number;
  /** True for PWM pins — they alternate between volts and 0V by duty. */
  pwm: boolean;
  duty: number;
}

/**
 * Is this board pin a ground pin (joins the reference net)?
 * @param pin - Library pin entry
 * @returns True for ground-role or GND-named pins
 */
function isGroundPin(pin: LibraryPin): boolean {
  return pin.role === 'ground' || /^(gnd|ground)/i.test(pin.name);
}

/**
 * Electrical drive of one board pin, or null when it is high-impedance.
 *
 * @param pin - Library pin entry from the board's pin map
 * @param config - The pin's user configuration (may be undefined)
 * @param logicVoltage - Board GPIO HIGH voltage (3.3 or 5)
 * @param seconds - Seconds on screen, for blinking
 * @returns Norton-source parameters or null (Hi-Z / input)
 */
function pinDrive(
  pin: LibraryPin,
  config: PinConfig | undefined,
  logicVoltage: number,
  seconds: number
): PinDrive | null {
  if (pin.role === 'power') {
    const name = pin.name.toLowerCase();
    const volts = name.includes('3') ? 3.3 : 5; // 3V3 rails vs 5V/VIN
    return { volts, ohms: RAIL_R, pwm: false, duty: 100 };
  }
  if (!config || config.mode === 'hiz') return null;
  if (config.mode === 'high') {
    return { volts: logicVoltage, ohms: GPIO_R, pwm: false, duty: 100 };
  }
  if (config.mode === 'low') {
    return { volts: 0, ohms: GPIO_R, pwm: false, duty: 100 };
  }
  if (config.mode === 'blink') {
    return { volts: isOnAt(seconds, config.hz ?? 1) ? logicVoltage : 0, ohms: GPIO_R, pwm: false, duty: 100 };
  }
  // PWM: alternates logicVoltage/0 — solved twice and combined by duty.
  return { volts: logicVoltage, ohms: GPIO_R, pwm: true, duty: config.duty ?? 50 };
}

/** Where a solve starts from: the answer to a circuit that is nearly the same. */
export interface StartingPoint {
  voltages?: number[];
  /** The same for a circuit with open gates, per set of those gates and voltage they are held at. */
  held?: Map<string, StartingPoint>;
}

/** What the equations give for every part, whether or not something decides it. */
type Outputs = AnalogOutputs & Required<Pick<AnalogOutputs, 'current' | 'voltageDrop'>>;

/**
 * Solve one analog island (analog parts + hardware boards) for DC node
 * voltages and branch currents. Use solveAnalogIsland(), which knows about gates that nothing drives.
 *
 * @param nodes - The island's nodes
 * @param edges - The island's edges (wires between terminals)
 * @param seconds - Seconds on screen, for blinking pins
 * @param nearby - For many solves of one circuit with slightly different values: the answer of each
 *   is kept in here and the next one starts from it, which is much faster
 * @returns Per-node solver outputs keyed by node id
 */
export function solveOperatingPoint(
  nodes: DigiNode[],
  edges: DigiEdge[],
  seconds = 0,
  nearby: StartingPoint = {}
): Map<string, Outputs> {
  const outputs = new Map<string, Outputs>(
    nodes.map((n) => [n.id, { current: 0, voltageDrop: 0, voltages: {} }])
  );
  const unsolved = (reason: string): Map<string, Outputs> =>
    new Map(nodes.map((n) => [n.id, { current: 0, voltageDrop: 0, unsolved: reason }]));

  const cell = nodes.find((n) => n.type === 'subckt');
  if (cell) return unsolved(`${cell.data.label} is a cell, and cells have no analog model`);

  const conflict = supplyConflict(nodes);
  if (conflict) return unsolved(conflict);

  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  // --- Electrical nets: union-find over "<nodeId>/<terminal>" keys ----------
  const parent = new Map<string, string>();
  for (const node of nodes) {
    for (const terminal of terminalsOfNode(node)) {
      const key = `${node.id}/${terminal}`;
      parent.set(key, key);
    }
  }
  if (nodes.some((node) => isSupply(node) || node.type === DRIVER)) parent.set(IMPLICIT_GROUND, IMPLICIT_GROUND);
  const find = (key: string): string => {
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let cursor = key;
    while (parent.get(cursor) !== root) {
      const next = parent.get(cursor)!;
      parent.set(cursor, root);
      cursor = next;
    }
    return root;
  };
  const union = (a: string, b: string): void => {
    if (parent.has(a) && parent.has(b)) parent.set(find(a), find(b));
  };
  const handleTerminal = (
    handle: string | null | undefined,
    nodeId: string
  ): string => {
    if (handle && (handle.startsWith('t:') || handle.startsWith('s:'))) {
      return handle.slice(2);
    }
    if (handle) return handle;
    const node = nodeById.get(nodeId);
    return node ? terminalsOfNode(node)[0] : 'a';
  };
  for (const edge of edges) {
    union(
      `${edge.source}/${handleTerminal(edge.sourceHandle, edge.source)}`,
      `${edge.target}/${handleTerminal(edge.targetHandle, edge.target)}`
    );
  }

  // Ground is one global net: ground symbols + every board GND pin.
  const groundKeys: string[] = parent.has(IMPLICIT_GROUND) ? [IMPLICIT_GROUND] : [];
  for (const node of nodes) {
    if (node.type === 'ground') groundKeys.push(`${node.id}/gnd`);
    if (node.type === 'hardware') {
      for (const pin of node.data.pins ?? []) {
        if (isGroundPin(pin)) groundKeys.push(`${node.id}/${pin.name}`);
      }
    }
  }
  // Without any ground, the first battery's negative side is ground, as it is for logic levels.
  const battery = nodes.find(({ type }) => type === 'vsource');
  if (battery && groundKeys.length === 1 && groundKeys[0] === IMPLICIT_GROUND && !nodes.some(isSupply)) groundKeys.push(`${battery.id}/neg`);
  for (let i = 1; i < groundKeys.length; i++) union(groundKeys[0], groundKeys[i]);

  // Board pin drives (power rails + configured GPIO), evaluated at sim time.
  const drives: { nodeId: string; terminal: string; drive: PinDrive }[] = [];
  for (const node of nodes) {
    if (node.type === DRIVER) {
      drives.push({ nodeId: node.id, terminal: 'out', drive: { volts: node.data.param ?? 0, ohms: GPIO_R, pwm: false, duty: 100 } });
    }
    if (node.type !== 'hardware') continue;
    const logicVoltage = node.data.logicVoltage ?? DEFAULT_LOGIC_V;
    for (const pin of node.data.pins ?? []) {
      if (isGroundPin(pin)) continue;
      const drive = pinDrive(pin, node.data.pinConfig?.[pin.name], logicVoltage, seconds);
      if (drive) drives.push({ nodeId: node.id, terminal: pin.name, drive });
    }
  }

  // Net index per terminal key.
  const netOf = new Map<string, number>();
  const roots: string[] = [];
  const rootIndex = new Map<string, number>();
  Array.from(parent.keys()).forEach((key) => {
    const root = find(key);
    if (!rootIndex.has(root)) {
      rootIndex.set(root, roots.length);
      roots.push(root);
    }
    netOf.set(key, rootIndex.get(root)!);
  });

  const sources = nodes
    .filter((n) => n.type === 'vsource')
    .map(({ id, data }): Source => ({ pos: `${id}/pos`, neg: `${id}/neg`, volts: data.param ?? DEFAULT_VSOURCE_V, nodeIds: [id] }));
  // Supply symbols that are wired together are one source, not two that fight.
  const supplySources = new Map<string, Source>();
  for (const node of nodes.filter(isSupply)) {
    const pos = `${node.id}/vdd`;
    const key = `${find(pos)} ${supplyVolts(node)}`;
    const same = supplySources.get(key);
    if (same) same.nodeIds.push(node.id);
    else supplySources.set(key, { pos, neg: IMPLICIT_GROUND, volts: supplyVolts(node), nodeIds: [node.id] });
  }
  sources.push(...Array.from(supplySources.values()));
  const sourceOf = (nodeId: string): number => sources.findIndex(({ nodeIds }) => nodeIds.includes(nodeId));
  const referenceKey =
    groundKeys[0] ?? sources[0]?.neg ?? roots[0];
  const referenceNet = referenceKey !== undefined ? netOf.get(referenceKey)! : 0;

  const netCount = roots.length;
  const unknowns = netCount - 1 + sources.length;
  if (sources.length === 0 && drives.length === 0) {
    return outputs; // nothing drives this island
  }
  // Sources in a ring are shorted or contradict each other. The equations have one answer otherwise.
  const heldBy = roots.map((_, net) => net);
  const heldWith = (net: number): number => (heldBy[net] === net ? net : (heldBy[net] = heldWith(heldBy[net])));
  for (const { pos, neg } of sources) {
    const [a, b] = [pos, neg].map((key) => heldWith(netOf.get(key)!));
    if (a === b) return unsolved('the supplies are shorted or contradict each other');
    heldBy[a] = b;
  }

  /** Matrix row/column of a net (-1 = reference, folded away). */
  const netVar = (net: number): number => (net < referenceNet ? net : net - 1);
  const varOfKey = (key: string): number => {
    const net = netOf.get(key)!;
    return net === referenceNet ? -1 : netVar(net);
  };

  const leds = nodes.filter((n) => n.type === 'led');
  const fets = nodes.filter((n) => n.type === 'nmos' || n.type === 'pmos');
  const supplies = nodes.filter(isSupply).map(supplyVolts);
  const rail = supplies.length > 0 ? Math.max(...supplies) : undefined;

  /**
   * One full DC solve with PWM pins forced on or off.
   * @param pwmOn - Whether PWM pins drive their HIGH level (vs 0V)
   * @returns Per-node outputs for this PWM phase, or why there are none
   */
  const solveOnce = (pwmOn: boolean): Map<string, Outputs> | string => {
    let ledOn = new Map<string, boolean>(leds.map((l) => [l.id, true]));
    const start = nearby.voltages ?? [];
    let voltages = start;
    let settled = false;

    /**
     * Solved voltage of a terminal's net (0 for the reference net).
     * @param nodeId - Component node id
     * @param terminal - Terminal name
     * @returns Volts relative to the reference net
     */
    const voltageAt = (nodeId: string, terminal: string): number => {
      const index = varOfKey(`${nodeId}/${terminal}`);
      return index >= 0 && index < voltages.length ? voltages[index] : 0;
    };

    const fetVoltages = (id: string): FetVoltages => ({
      d: voltageAt(id, 'd'),
      g: voltageAt(id, 'g'),
      s: voltageAt(id, 's'),
      b: voltageAt(id, 'b'),
    });

    const lastStep = fets.length > 0 ? 2 * MAX_NEWTON_ITERATIONS + HELD_STEPS : MAX_NEWTON_ITERATIONS;
    for (let iteration = 0; iteration < lastStep && !settled; iteration++) {
      const held = iteration - MAX_NEWTON_ITERATIONS;
      if (held === 0) voltages = start;
      const hold = held < 0 || held >= HELD_STEPS ? 0 : HOLD_G * HOLD_FADE ** Math.max(0, held - HOLD_STEPS);
      const size = unknowns;
      const matrix: number[][] = Array.from({ length: size }, () => Array(size).fill(0));
      const rhs: number[] = Array(size).fill(0);

      /** Stamp a conductance between two terminal keys. */
      const stampG = (keyA: string, keyB: string, g: number): void => {
        const a = varOfKey(keyA);
        const b = varOfKey(keyB);
        if (a >= 0) matrix[a][a] += g;
        if (b >= 0) matrix[b][b] += g;
        if (a >= 0 && b >= 0) {
          matrix[a][b] -= g;
          matrix[b][a] -= g;
        }
      };
      /** Add an independent current (amps) flowing INTO a terminal's net. */
      const stampI = (key: string, amps: number): void => {
        const index = varOfKey(key);
        if (index >= 0) rhs[index] += amps;
      };

      for (const node of nodes) {
        const type = node.type ?? '';
        if (type === 'resistor') {
          const ohms = Math.max(0.001, node.data.param ?? DEFAULT_RESISTOR_OHMS);
          stampG(`${node.id}/a`, `${node.id}/b`, 1 / ohms);
        } else if (type === 'potentiometer') {
          const max = Math.max(1, node.data.param ?? DEFAULT_POT_OHMS);
          const ohms = Math.max(0.5, (max * (node.data.percent ?? 50)) / 100);
          stampG(`${node.id}/a`, `${node.id}/b`, 1 / ohms);
        } else if (type === 'analogSwitch') {
          if (node.data.closed) {
            stampG(`${node.id}/a`, `${node.id}/b`, 1 / SWITCH_R_ON);
          }
        } else if (type === 'led') {
          if (ledOn.get(node.id)) {
            // On segment: I = (V - VF) / R_ON → conductance + RHS shift.
            const g = 1 / LED_R_ON;
            stampG(`${node.id}/anode`, `${node.id}/cathode`, g);
            stampI(`${node.id}/anode`, g * LED_VF);
            stampI(`${node.id}/cathode`, -g * LED_VF);
          } else {
            stampG(`${node.id}/anode`, `${node.id}/cathode`, G_MIN);
          }
        } else if (type === 'nmos' || type === 'pmos') {
          // I(v) ≈ I(v0) + Σ slope·(v − v0) over drain, gate and source.
          const v0 = fetVoltages(node.id);
          const amps = fetOperatingPoint(node, v0, rail).amps;
          const drain = varOfKey(`${node.id}/d`);
          const sourceVar = varOfKey(`${node.id}/s`);
          let offset = amps;
          for (const terminal of ['d', 'g', 's'] as const) {
            const nudged = { ...v0, [terminal]: v0[terminal] + SLOPE_V };
            const slope = (fetOperatingPoint(node, nudged, rail).amps - amps) / SLOPE_V;
            offset -= slope * v0[terminal];
            const column = varOfKey(`${node.id}/${terminal}`);
            if (column < 0) continue;
            if (drain >= 0) matrix[drain][column] += slope;
            if (sourceVar >= 0) matrix[sourceVar][column] -= slope;
          }
          stampI(`${node.id}/d`, -offset);
          stampI(`${node.id}/s`, offset);
          stampG(`${node.id}/g`, `${node.id}/s`, G_MIN);
          stampG(`${node.id}/d`, `${node.id}/s`, G_MIN);
        }
      }
      // Board pins: Norton source (volts behind ohms) from pin net to reference.
      for (const { nodeId, terminal, drive } of drives) {
        const volts = drive.pwm && !pwmOn ? 0 : drive.volts;
        const g = 1 / drive.ohms;
        const index = varOfKey(`${nodeId}/${terminal}`);
        if (index >= 0) {
          matrix[index][index] += g;
          rhs[index] += volts * g;
        }
      }
      // Voltage sources: extra current unknown per source, V(pos) - V(neg) = V.
      sources.forEach((source, sourceIndex) => {
        const row = netCount - 1 + sourceIndex;
        const pos = varOfKey(source.pos);
        const neg = varOfKey(source.neg);
        if (pos >= 0) {
          matrix[pos][row] += 1;
          matrix[row][pos] += 1;
        }
        if (neg >= 0) {
          matrix[neg][row] -= 1;
          matrix[row][neg] -= 1;
        }
        rhs[row] = source.volts;
      });
      // Tiny leak to reference keeps floating nets from making it singular.
      for (let net = 0; net < netCount; net++) {
        if (net === referenceNet) continue;
        matrix[netVar(net)][netVar(net)] += G_MIN + hold;
        rhs[netVar(net)] += hold * (voltages[netVar(net)] ?? 0);
      }

      const solution = gaussianSolve(matrix, rhs);
      if (!solution) return 'its equations have no single answer';
      let moved = 0;
      if (fets.length > 0) {
        for (let i = 0; i < netCount - 1; i++) {
          const step = solution[i] - (voltages[i] ?? 0);
          moved = Math.max(moved, Math.abs(step));
          solution[i] = (voltages[i] ?? 0) + Math.max(-MAX_STEP_V, Math.min(MAX_STEP_V, step));
        }
      }
      voltages = solution;

      // Re-pick LED segments; stop as soon as every choice is consistent.
      const nextOn = new Map<string, boolean>();
      let changed = false;
      for (const led of leds) {
        const drop = voltageAt(led.id, 'anode') - voltageAt(led.id, 'cathode');
        const on = drop > LED_VF;
        nextOn.set(led.id, on);
        if (on !== ledOn.get(led.id)) changed = true;
      }
      ledOn = nextOn;
      settled = !changed && moved < SETTLED_V && hold === 0;
    }
    if (!settled) return 'the solver did not settle on one answer';
    nearby.voltages = voltages;

    // Nets that conduct to the reference. Any other net floats and has no voltage.
    const link = roots.map((_, net) => net);
    const linkOf = (net: number): number => (link[net] === net ? net : (link[net] = linkOf(link[net])));
    const join = (keyA: string, keyB: string): void => {
      link[linkOf(netOf.get(keyA)!)] = linkOf(netOf.get(keyB)!);
    };
    for (const node of nodes) {
      const type = node.type ?? '';
      if (
        type === 'resistor' ||
        type === 'potentiometer' ||
        (type === 'analogSwitch' && node.data.closed)
      ) {
        join(`${node.id}/a`, `${node.id}/b`);
      } else if (type === 'led' && ledOn.get(node.id)) {
        join(`${node.id}/anode`, `${node.id}/cathode`);
      } else if (type === 'nmos' || type === 'pmos') {
        const { region } = fetOperatingPoint(node, fetVoltages(node.id), rail).op;
        if (region !== 'Cutoff') join(`${node.id}/d`, `${node.id}/s`);
      }
    }
    for (const { pos, neg } of sources) join(pos, neg);
    for (const { nodeId, terminal } of drives) {
      link[linkOf(netOf.get(`${nodeId}/${terminal}`)!)] = linkOf(referenceNet);
    }

    // --- Per-component outputs for this phase -------------------------------
    const phase = new Map<string, Outputs>(
      nodes.map((n) => [n.id, { current: 0, voltageDrop: 0 }])
    );
    nodes.forEach((node) => {
      const type = node.type ?? '';
      const out = phase.get(node.id)!;
      out.voltages = {};
      for (const terminal of terminalsOfNode(node)) {
        if (linkOf(netOf.get(`${node.id}/${terminal}`)!) === linkOf(referenceNet)) {
          out.voltages[terminal] = voltageAt(node.id, terminal);
        }
      }
      if (type === 'resistor' || type === 'potentiometer' || type === 'analogSwitch') {
        const drop = voltageAt(node.id, 'a') - voltageAt(node.id, 'b');
        if (type === 'analogSwitch') {
          out.current = node.data.closed ? Math.abs(drop) / SWITCH_R_ON : 0;
          out.voltageDrop = drop;
          return;
        }
        let ohms = Math.max(0.001, node.data.param ?? DEFAULT_RESISTOR_OHMS);
        if (type === 'potentiometer') {
          const max = Math.max(1, node.data.param ?? DEFAULT_POT_OHMS);
          ohms = Math.max(0.5, (max * (node.data.percent ?? 50)) / 100);
        }
        out.current = Math.abs(drop) / ohms;
        out.voltageDrop = drop;
      } else if (type === 'led') {
        const drop = voltageAt(node.id, 'anode') - voltageAt(node.id, 'cathode');
        const current = ledOn.get(node.id) ? Math.max(0, (drop - LED_VF) / LED_R_ON) : 0;
        out.current = current;
        out.voltageDrop = drop;
        out.brightness = Math.min(1, current / LED_FULL_A);
      } else if (type === 'nmos' || type === 'pmos') {
        const v = fetVoltages(node.id);
        const { op } = fetOperatingPoint(node, v, rail);
        out.current = op.ids;
        out.voltageDrop = Math.abs(v.d - v.s);
        out.region = op.region;
        out.vth = op.vth;
        out.cdf = op.cdf;
      } else if (type === 'vsource' || type === 'vdd') {
        const index = sourceOf(node.id);
        const { volts, nodeIds } = sources[index];
        // Symbols wired together share the current.
        out.current = Math.abs(voltages[netCount - 1 + index] ?? 0) / nodeIds.length;
        out.voltageDrop = volts;
      } else if (type === 'hardware' || type === DRIVER) {
        if (type === DRIVER) out.voltageDrop = voltageAt(node.id, 'out');
        // Board supply current: sum of what its driven pins push/sink.
        let total = 0;
        for (const { nodeId, terminal, drive } of drives) {
          if (nodeId !== node.id) continue;
          const volts = drive.pwm && !pwmOn ? 0 : drive.volts;
          total += Math.abs(volts - voltageAt(nodeId, terminal)) / drive.ohms;
        }
        out.current = total;
      }
    });
    return phase;
  };

  // PWM pins → two phases combined by duty (square-wave time average);
  // otherwise one solve is exact.
  const pwmDrives = drives.filter((d) => d.drive.pwm);
  const onPhase = solveOnce(true);
  if (typeof onPhase === 'string') return unsolved(onPhase);
  const duty = pwmDrives.length > 0 ? (pwmDrives[0].drive.duty ?? 50) / 100 : 1;
  const offPhase = pwmDrives.length > 0 && duty < 1 ? solveOnce(false) : null;
  if (typeof offPhase === 'string') return unsolved(offPhase);

  nodes.forEach((node) => {
    const out = outputs.get(node.id)!;
    const on = onPhase.get(node.id)!;
    const off = offPhase?.get(node.id);
    const mix = (a: number, b: number): number => duty * a + (1 - duty) * b;
    out.current = off ? mix(on.current, off.current) : on.current;
    out.voltageDrop = off ? mix(on.voltageDrop, off.voltageDrop) : on.voltageDrop;
    out.voltages = on.voltages;
    if (off) {
      out.voltages = {};
      for (const [terminal, volts] of Object.entries(on.voltages ?? {})) {
        const low = off.voltages?.[terminal];
        if (low !== undefined) out.voltages[terminal] = mix(volts, low);
      }
    }
    if (on.brightness !== undefined) {
      out.brightness = off ? mix(on.brightness, off.brightness ?? 0) : on.brightness;
    }
    if (on.region) out.region = on.region;
    if (on.vth !== undefined) out.vth = on.vth;
    if (on.cdf) out.cdf = on.cdf;
    if (node.type === 'led' && out.current > LED_MAX_A) {
      out.simWarning = `LED overcurrent (${Math.round(out.current * 1000)}mA) — add a series resistor`;
    }
  });
  return outputs;
}

/**
 * Solve Ax = b by Gaussian elimination with partial pivoting.
 *
 * @param matrix - Dense square matrix (mutated)
 * @param rhs - Right-hand side (mutated)
 * @returns Solution vector, or null when the system has no unique solution
 */
function gaussianSolve(matrix: number[][], rhs: number[]): number[] | null {
  const size = rhs.length;
  for (let col = 0; col < size; col++) {
    // Partial pivot: bring the largest remaining |entry| to the diagonal.
    let pivotRow = col;
    for (let row = col + 1; row < size; row++) {
      if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivotRow][col])) pivotRow = row;
    }
    if (pivotRow !== col) {
      [matrix[col], matrix[pivotRow]] = [matrix[pivotRow], matrix[col]];
      [rhs[col], rhs[pivotRow]] = [rhs[pivotRow], rhs[col]];
    }
    const pivot = matrix[col][col];
    if (pivot === 0) return null;
    for (let row = col + 1; row < size; row++) {
      const factor = matrix[row][col] / pivot;
      if (factor === 0) continue;
      for (let k = col; k < size; k++) matrix[row][k] -= factor * matrix[col][k];
      rhs[row] -= factor * rhs[col];
    }
  }
  const solution = Array(size).fill(0);
  for (let row = size - 1; row >= 0; row--) {
    let sum = rhs[row];
    for (let col = row + 1; col < size; col++) sum -= matrix[row][col] * solution[col];
    solution[row] = sum / matrix[row][row];
  }
  return solution.every(Number.isFinite) ? solution : null;
}
