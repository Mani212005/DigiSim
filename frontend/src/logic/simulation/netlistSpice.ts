/**
 * @file netlistSpice.ts
 * @description Generates SPICE (.cir) and Cadence Spectre native netlists from
 * DigiSim schematic nodes and edges. Maps component terminals to electrical nets,
 * formats 4-terminal MOSFETs, passive RLC components, voltage sources, diodes/LEDs,
 * and logic subcircuits with standard model cards and simulation controls.
 */

import type { DigiEdge, DigiNode, NetlistSpiceOptions } from '../../types';
import { openAll } from '../library/elements';
import { electricalCircuit } from '../wiring/nets';
import { isSupply, supplyName, supplyVolts } from '../wiring/supplies';
import { terminalsOfNode } from './mna';

/** What logic inputs swing to when the circuit has no supply. */
const DEFAULT_LOGIC_V = 5;

/**
 * Name of a supply's net, from the name on its symbol.
 * @param node - Supply symbol
 * @returns A name netlists accept, unlike the numbered ones
 */
function supplyNetName(node: DigiNode): string {
  const name = supplyName(node).replace(/[^A-Z0-9_]+/g, '_');
  return /^N?\d*$/.test(name) ? `V_${name}` : name;
}

/**
 * Name the electrical net of every terminal. Ground is net '0', a supply's net carries the
 * supply's name, and the others are numbered.
 *
 * @param canvasNodes - Canvas node list
 * @param canvasEdges - Canvas edge list
 * @returns Map from terminal key (`${nodeId}/${terminal}`) to net name (`N001`, `VDD`, `0`, etc.)
 */
export function buildNetMap(
  canvasNodes: DigiNode[],
  canvasEdges: DigiEdge[]
): Map<string, string> {
  const { nodes, edges } = electricalCircuit(canvasNodes, canvasEdges);
  const parent = new Map<string, string>();
  for (const node of nodes) {
    for (const terminal of terminalsOfNode(node)) {
      const key = `${node.id}/${terminal}`;
      parent.set(key, key);
    }
  }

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
    nodeId: string,
    nodesById: Map<string, DigiNode>
  ): string => {
    if (handle && (handle.startsWith('t:') || handle.startsWith('s:'))) {
      return handle.slice(2);
    }
    if (handle) return handle;
    const node = nodesById.get(nodeId);
    return node ? terminalsOfNode(node)[0] : 'a';
  };

  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  for (const edge of edges) {
    const srcTerm = handleTerminal(edge.sourceHandle, edge.source, nodesById);
    const tgtTerm = handleTerminal(edge.targetHandle, edge.target, nodesById);
    union(`${edge.source}/${srcTerm}`, `${edge.target}/${tgtTerm}`);
  }

  // Connect ground nodes and board GND pins to a common reference
  const gndKeys: string[] = [];
  for (const node of nodes) {
    if (node.type === 'ground') gndKeys.push(`${node.id}/gnd`);
    if (node.type === 'hardware') {
      for (const pin of node.data.pins ?? []) {
        if (pin.role === 'ground' || /^(gnd|ground)/i.test(pin.name)) {
          gndKeys.push(`${node.id}/${pin.name}`);
        }
      }
    }
  }
  for (let i = 1; i < gndKeys.length; i++) {
    union(gndKeys[0], gndKeys[i]);
  }
  // Without any ground, the first source's negative side is the reference, as in the solver.
  const supplies = nodes.filter(isSupply);
  const firstSource = nodes.find(({ type }) => type === 'vsource');
  if (gndKeys.length === 0 && supplies.length === 0 && firstSource) gndKeys.push(`${firstSource.id}/neg`);

  // Supply symbols with one name are one net.
  const supplyKeys = new Map<string, string>();
  for (const node of supplies) {
    const name = supplyNetName(node);
    if (!supplyKeys.has(name)) supplyKeys.set(name, `${node.id}/vdd`);
    union(`${node.id}/vdd`, supplyKeys.get(name)!);
  }

  const rootToNetName = new Map<string, string>();
  let netIndex = 1;
  const refRoot = gndKeys.length > 0 ? find(gndKeys[0]) : null;

  supplyKeys.forEach((key, name) => {
    if (!rootToNetName.has(find(key))) rootToNetName.set(find(key), name);
  });

  const result = new Map<string, string>();
  for (const key of Array.from(parent.keys())) {
    const root = find(key);
    if (refRoot && root === refRoot) {
      result.set(key, '0');
    } else {
      if (!rootToNetName.has(root)) {
        const name = `N${String(netIndex).padStart(3, '0')}`;
        rootToNetName.set(root, name);
        netIndex++;
      }
      result.set(key, rootToNetName.get(root)!);
    }
  }

  return result;
}

/** One ideal source in a netlist. */
interface NetlistSource {
  name: string;
  pos: string;
  neg: string;
  volts: number;
}

/**
 * List everything that holds a net at a voltage: sources, logic inputs, and each supply once.
 * @param nodes - Canvas nodes
 * @param getNet - Net of a part's terminal
 * @returns The sources
 */
function sourcesOf(nodes: DigiNode[], getNet: (nodeId: string, terminal: string) => string): NetlistSource[] {
  const supplies = nodes.filter(isSupply);
  const rail = supplies[0] ? supplyVolts(supplies[0]) : nodes.find(({ type }) => type === 'vsource')?.data.param;
  const seen = new Set<string>();
  return nodes.flatMap((node): NetlistSource[] => {
    const name = node.data.label;
    if (node.type === 'vsource') {
      return [{ name, pos: getNet(node.id, 'pos'), neg: getNet(node.id, 'neg'), volts: node.data.param ?? 5 }];
    }
    if (node.type === 'input') {
      return [{ name, pos: getNet(node.id, 'a'), neg: '0', volts: node.data.value === 1 ? rail ?? DEFAULT_LOGIC_V : 0 }];
    }
    if (!isSupply(node)) return [];
    const pos = getNet(node.id, 'vdd');
    const volts = supplyVolts(node);
    // A supply of 0 V wired to ground, such as VSS, is ground.
    if (seen.has(`${pos} ${volts}`) || (pos === '0' && volts === 0)) return [];
    seen.add(`${pos} ${volts}`);
    return [{ name, pos, neg: '0', volts }];
  });
}

/**
 * Net of a transistor's bulk. An automatic one is tied to ground, or to the supply for a PMOS.
 * @param node - Transistor
 * @param nodes - Canvas nodes
 * @param getNet - Net of a part's terminal
 * @returns Net name
 */
function bulkNet(node: DigiNode, nodes: DigiNode[], getNet: (nodeId: string, terminal: string) => string): string {
  if (node.data.autoBulk === false) return getNet(node.id, 'b');
  if (node.type === 'nmos') return '0';
  const supply = nodes.find(isSupply);
  return supply ? getNet(supply.id, 'vdd') : getNet(node.id, 's');
}

/**
 * Emit a standard SPICE (.cir) netlist representation of the circuit.
 *
 * @param canvasNodes - Array of schematic nodes
 * @param canvasEdges - Array of schematic edges
 * @param options - Netlist generation parameters (title, format, etc.)
 * @returns Multi-line SPICE .cir string
 */
export function generateSpiceNetlist(
  canvasNodes: DigiNode[],
  canvasEdges: DigiEdge[],
  options: NetlistSpiceOptions = {}
): string {
  const { nodes, edges } = openAll({ nodes: canvasNodes, edges: canvasEdges });
  const title = options.title ?? 'DigiSim Circuit SPICE Netlist';
  const netMap = buildNetMap(nodes, edges);
  const getNet = (nodeId: string, terminal: string): string =>
    netMap.get(`${nodeId}/${terminal}`) ?? '0';

  const lines: string[] = [];
  lines.push(`* ${title}`);
  lines.push('* Generated by DigiSim AI EDA Platform');
  lines.push('');

  if (options.includeModels !== false) {
    lines.push('* --- PDK Model Cards ---');
    lines.push('.model NMOS180 NMOS (LEVEL=1 VTO=0.45 TOX=4.0n KP=170u GAMMA=0.45 LAMBDA=0.04)');
    lines.push('.model PMOS180 PMOS (LEVEL=1 VTO=-0.42 TOX=4.0n KP=85u GAMMA=0.45 LAMBDA=0.04)');
    lines.push('.model DLED D (IS=1e-14 N=1.8 RS=8.0 BV=5.0 IBV=10u)');
    lines.push('.model SMOD VSWITCH (RON=0.01 ROFF=1e8 VON=2.5 VOFF=0.5)');
    lines.push('');
    lines.push('* --- Standard Logic Subcircuits ---');
    lines.push('.subckt AND2 IN1 IN2 OUT VDD VSS');
    lines.push('M1 INT1 IN1 VSS VSS NMOS180 W=1.8u L=0.18u');
    lines.push('M2 OUT IN2 INT1 VSS NMOS180 W=1.8u L=0.18u');
    lines.push('M3 OUT IN1 VDD VDD PMOS180 W=3.6u L=0.18u');
    lines.push('M4 OUT IN2 VDD VDD PMOS180 W=3.6u L=0.18u');
    lines.push('.ends AND2');
    lines.push('');
    lines.push('.subckt INV IN OUT VDD VSS');
    lines.push('M1 OUT IN VSS VSS NMOS180 W=1.8u L=0.18u');
    lines.push('M2 OUT IN VDD VDD PMOS180 W=3.6u L=0.18u');
    lines.push('.ends INV');
    lines.push('');
  }

  lines.push('* --- Component Instances ---');
  let resCount = 1;
  let vCount = 1;
  let ledCount = 1;
  let swCount = 1;
  let nmosCount = 1;
  let pmosCount = 1;
  let gateCount = 1;

  for (const { name, pos, neg, volts } of sourcesOf(nodes, getNet)) {
    lines.push(`V${vCount++} ${pos} ${neg} DC ${volts} ; ${name.replace(/\s+/g, '_')}`);
  }

  for (const node of nodes) {
    const type = node.type ?? '';
    const name = node.data.label.replace(/\s+/g, '_');

    if (type === 'resistor') {
      const nA = getNet(node.id, 'a');
      const nB = getNet(node.id, 'b');
      const ohms = node.data.param ?? 220;
      lines.push(`R${resCount++} ${nA} ${nB} ${ohms} ; ${name}`);
    } else if (type === 'potentiometer') {
      const nA = getNet(node.id, 'a');
      const nB = getNet(node.id, 'b');
      const nWip = `${nA}_WIP`;
      const maxOhms = node.data.param ?? 10000;
      const pct = (node.data.percent ?? 50) / 100;
      const r1 = Math.max(0.1, maxOhms * pct);
      const r2 = Math.max(0.1, maxOhms * (1 - pct));
      lines.push(`Rpot1_${resCount} ${nA} ${nWip} ${r1.toFixed(1)} ; ${name} upper`);
      lines.push(`Rpot2_${resCount++} ${nWip} ${nB} ${r2.toFixed(1)} ; ${name} lower`);
    } else if (type === 'output') {
      lines.push(`* Output ${name} is net ${getNet(node.id, 'a')}`);
    } else if (type === 'led') {
      const anode = getNet(node.id, 'anode');
      const cathode = getNet(node.id, 'cathode');
      lines.push(`D${ledCount++} ${anode} ${cathode} DLED ; ${name}`);
    } else if (type === 'analogSwitch') {
      const nA = getNet(node.id, 'a');
      const nB = getNet(node.id, 'b');
      const ctrl = node.data.closed ? 'VDD' : '0';
      lines.push(`S${swCount++} ${nA} ${nB} ${ctrl} 0 SMOD ; ${name} (${node.data.closed ? 'closed' : 'open'})`);
    } else if (type === 'nmos' || type === 'nmosNode') {
      const d = getNet(node.id, 'd');
      const g = getNet(node.id, 'g');
      const s = getNet(node.id, 's');
      const b = bulkNet(node, nodes, getNet);
      const w = node.data.width ?? 1.8;
      const l = node.data.length ?? 0.18;
      lines.push(`M_NMOS${nmosCount++} ${d} ${g} ${s} ${b} NMOS180 W=${w}u L=${l}u ; ${name}`);
    } else if (type === 'pmos' || type === 'pmosNode') {
      const d = getNet(node.id, 'd');
      const g = getNet(node.id, 'g');
      const s = getNet(node.id, 's');
      const b = bulkNet(node, nodes, getNet);
      const w = node.data.width ?? 3.6;
      const l = node.data.length ?? 0.18;
      lines.push(`M_PMOS${pmosCount++} ${d} ${g} ${s} ${b} PMOS180 W=${w}u L=${l}u ; ${name}`);
    } else if (['andGate', 'orGate', 'nandGate', 'norGate', 'xorGate', 'xnorGate', 'notGate'].includes(type)) {
      const in1 = getNet(node.id, 'a');
      const in2 = type === 'notGate' ? '0' : getNet(node.id, 'b');
      const out = getNet(node.id, 'out');
      const subckt = type === 'notGate' ? 'INV' : 'AND2';
      lines.push(`X_GATE${gateCount++} ${in1} ${in2} ${out} VDD 0 ${subckt} ; ${name}`);
    }
  }

  lines.push('');
  lines.push('* --- Simulation Directives ---');
  lines.push('.op');
  lines.push('.end');

  return lines.join('\n');
}

/**
 * Emit a Cadence Spectre native syntax netlist representation of the circuit.
 *
 * @param canvasNodes - Array of schematic nodes
 * @param canvasEdges - Array of schematic edges
 * @param options - Netlist options
 * @returns Multi-line Spectre native netlist string
 */
export function generateSpectreNetlist(
  canvasNodes: DigiNode[],
  canvasEdges: DigiEdge[],
  options: NetlistSpiceOptions = {}
): string {
  const { nodes, edges } = openAll({ nodes: canvasNodes, edges: canvasEdges });
  const title = options.title ?? 'DigiSim Circuit Spectre Netlist';
  const netMap = buildNetMap(nodes, edges);
  const getNet = (nodeId: string, terminal: string): string =>
    netMap.get(`${nodeId}/${terminal}`) ?? '0';

  const lines: string[] = [];
  lines.push(`// ${title}`);
  lines.push('// Cadence Spectre Native Format — Generated by DigiSim');
  lines.push('simulator lang=spectre');
  lines.push('global 0');
  lines.push('');

  lines.push('// --- Model Cards ---');
  lines.push('model nmos180 nmos level=1 vto=0.45 tox=4.0n kp=170u lambda=0.04');
  lines.push('model pmos180 pmos level=1 vto=-0.42 tox=4.0n kp=85u lambda=0.04');
  lines.push('model dled diode is=1e-14 n=1.8 rs=8.0');
  lines.push('');

  lines.push('// --- Components ---');
  let idx = 1;
  for (const { name, pos, neg, volts } of sourcesOf(nodes, getNet)) {
    lines.push(`v${idx++} (${pos} ${neg}) vsource dc=${volts} type=dc // ${name.toLowerCase().replace(/\s+/g, '_')}`);
  }
  for (const node of nodes) {
    const type = node.type ?? '';
    const name = node.data.label.toLowerCase().replace(/\s+/g, '_');

    if (type === 'resistor') {
      const nA = getNet(node.id, 'a');
      const nB = getNet(node.id, 'b');
      const ohms = node.data.param ?? 220;
      lines.push(`r${idx++} (${nA} ${nB}) resistor r=${ohms} // ${name}`);
    } else if (type === 'output') {
      lines.push(`// Output ${name} is net ${getNet(node.id, 'a')}`);
    } else if (type === 'nmos' || type === 'nmosNode') {
      const d = getNet(node.id, 'd');
      const g = getNet(node.id, 'g');
      const s = getNet(node.id, 's');
      const b = bulkNet(node, nodes, getNet);
      const w = node.data.width ?? 1.8;
      const l = node.data.length ?? 0.18;
      lines.push(`m${idx++} (${d} ${g} ${s} ${b}) nmos180 w=${w}u l=${l}u // ${name}`);
    } else if (type === 'pmos' || type === 'pmosNode') {
      const d = getNet(node.id, 'd');
      const g = getNet(node.id, 'g');
      const s = getNet(node.id, 's');
      const b = bulkNet(node, nodes, getNet);
      const w = node.data.width ?? 3.6;
      const l = node.data.length ?? 0.18;
      lines.push(`m${idx++} (${d} ${g} ${s} ${b}) pmos180 w=${w}u l=${l}u // ${name}`);
    }
  }

  lines.push('');
  lines.push('// --- Analyses ---');
  lines.push('dcOp dc dev=v1 param=dc start=0 stop=5 step=0.1');
  lines.push('');

  return lines.join('\n');
}

/**
 * Trigger browser file download of standard SPICE (.cir) netlist.
 *
 * @param nodes - Schematic nodes
 * @param edges - Schematic edges
 * @param filename - Name for downloaded .cir file
 */
export function downloadSpiceNetlist(
  nodes: DigiNode[],
  edges: DigiEdge[],
  filename = 'digisim_circuit'
): void {
  const content = generateSpiceNetlist(nodes, edges, { title: filename });
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.cir') ? filename : `${filename}.cir`;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Trigger browser file download of Cadence Spectre (.scs) netlist.
 *
 * @param nodes - Schematic nodes
 * @param edges - Schematic edges
 * @param filename - Name for downloaded .scs file
 */
export function downloadSpectreNetlist(
  nodes: DigiNode[],
  edges: DigiEdge[],
  filename = 'digisim_circuit'
): void {
  const content = generateSpectreNetlist(nodes, edges, { title: filename });
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.scs') ? filename : `${filename}.scs`;
  anchor.click();
  URL.revokeObjectURL(url);
}


