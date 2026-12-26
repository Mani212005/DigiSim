/**
 * @file index.ts
 * @description Shared TypeScript types for the DigiSim frontend. All domain,
 * component-prop, and auth types live here (never inline in components), and the
 * backend API contracts are re-exported from ./api so callers have one import site.
 */

import type { ChangeEvent, ReactNode } from 'react';
import type { Edge, Node, NodeProps, Viewport } from 'reactflow';
import type {
  AuthUser,
  CircuitExportJSON,
  CircuitNodeType,
  EnrollResponse,
  InventoryItem,
  LibraryComponent,
  LibraryComponentDetail,
  LibraryPin,
  LibrarySearchResult,
  ProjectFolder,
  YoloNodeType,
} from './api';

export * from './api';
export * from './pdk';
export * from './hierarchy';

// ---------------------------------------------------------------------------
// Circuit domain
// ---------------------------------------------------------------------------

/** Generated canvas state for the opt-in development screenshot runner. */
export interface ScreenshotCanvasState {
  nodes: DigiNode[];
  edges: DigiEdge[];
}

/** Data payload attached to every ReactFlow node in DigiSim. */
export interface NodeData {
  /** Hierarchical reference ID to a CustomComponentDefinition */
  subcircuitRef?: string;

  label: string;
  /** Original schematic detector score in [0, 1]. */
  detectionConfidence?: number;
  /** Logic level: 0 (LOW), 1 (HIGH), 'Z' (High-Z), or 'X' (Undefined). */
  value?: number | string | Record<string, number | string>;
  /** Elements with latches or flip-flops inside: what these hold. */
  memory?: ElementMemory;
  /** Hardware nodes only: pin layout copied from the library pin map. */
  pins?: LibraryPin[];
  /** Hardware nodes only: shared-library identity for this part. */
  libraryComponentId?: number;
  /** Hardware nodes only: library category (board, sensor, …). */
  category?: string;
  /** Hardware nodes only: reference image used as the node thumbnail. */
  imageId?: number | null;
  /** Analog parts: primary parameter — volts (vsource) or ohms (resistor/pot max). */
  param?: number;
  /** Parts that drive a logic level: volts of a 1, when the user chose them. */
  highVolts?: number;
  /** Potentiometer wiper position, 0–100 (% of max ohms). */
  percent?: number;
  /** Switch state: true = conducting. */
  closed?: boolean;
  /** Analog solver output: branch current through the part (amps). */
  current?: number;
  /** Analog solver output: voltage across the part (volts). */
  voltageDrop?: number;
  /** Analog solver output: volts to ground per terminal; a floating terminal is left out. */
  voltages?: Record<string, number>;
  /** True when no solver could answer for this part; simWarning says why. */
  notSimulated?: boolean;
  /** Analog solver output: LED brightness, 0–1 (full at nominal current). */
  brightness?: number;
  /** Analog solver output: human-readable problem, e.g. LED overcurrent. */
  simWarning?: string;
  /** Hardware nodes: per-pin behavior config, keyed by pin name (S3). */
  pinConfig?: Record<string, PinConfig>;
  /** Hardware nodes: GPIO HIGH voltage (3.3 or 5). */
  logicVoltage?: number;
  /** Hardware nodes: community part — its pin map can be edited and saved. */
  editablePins?: boolean;
  /** PDK / MOSFET nodes: Process technology node ('180nm' | '90nm' | '28nm'). */
  techNode?: import('./pdk').TechNode;
  /** PDK / MOSFET nodes: Channel width in microns (um). */
  width?: number;
  /** PDK / MOSFET nodes: Channel length in microns (um). */
  length?: number;
  /** PDK / MOSFET nodes: Number of fingers. */
  nf?: number;
  /** PDK / MOSFET nodes: Auto-bulk fallback to VSS/VDD. */
  autoBulk?: boolean;
  /** PDK / MOSFET solver outputs: Live operating region. */
  region?: import('./pdk').OperatingRegion;
  /** PDK / MOSFET solver outputs: Effective threshold voltage (V). */
  vth?: number;
  /** PDK / MOSFET solver outputs: Calculated CDF parameters. */
  cdf?: import('./pdk').CDFParameters;
  /** Subckt nodes: OpenAccess cell name (e.g. INVERTER). */
  cellName?: string;
  /** Subckt nodes: OpenAccess library name (e.g. worklib). */
  libraryName?: string;
  /** Subckt nodes: Instance parameter overrides. */
  params?: Record<string, number | string>;
  /** Pin binding string (e.g. GPIO 4). */
  pin?: string;
  /** Input pin states for gate status indicators. */
  inputA?: number | string;
  inputB?: number | string;
  a?: number | string;
  b?: number | string;
}

/** Analog solver outputs for one component (subset of NodeData fields). */
export interface AnalogOutputs {
  /** Amps. Left out, like the voltages, when it depends on a gate that nothing drives. */
  current?: number;
  voltageDrop?: number;
  /** Volts to ground per terminal; a floating terminal is left out. */
  voltages?: Record<string, number>;
  /** Why the solver has no answer. The other fields then mean nothing. */
  unsolved?: string;
  /** On a transistor: why it is not known whether it conducts. */
  undecided?: string;
  /** Terminals, and 'current', that were left out because they depend on such a transistor. */
  unsure?: string[];
  brightness?: number;
  simWarning?: string;
  region?: import('./pdk').OperatingRegion;
  vth?: number;
  cdf?: import('./pdk').CDFParameters;
}

/** Plain-data answer for one circuit: readings, or the reason there are none. */
export type SolveReport =
  | {
      status: 'ok';
      /** 0, 1, 'X' (conflict or unknown) or 'Z' (floating) per logic part. */
      logic_values?: Record<string, number | string>;
      /** Volts to ground per part and terminal; a floating terminal is left out. */
      terminal_voltages?: Record<string, Record<string, number>>;
      /** Amps through each analog part. */
      currents?: Record<string, number>;
      warnings?: string[];
    }
  | { status: 'not_supported'; reason: string }
  | { status: 'error'; error: string };

/** Electrical behavior of one configurable board pin (S3 pin stubs). */
export type PinMode = 'hiz' | 'high' | 'low' | 'blink' | 'pwm';

/** Per-pin configuration stored on hardware nodes. */
export interface PinConfig {
  mode: PinMode;
  /** Blink frequency in Hz (blink mode). */
  hz?: number;
  /** PWM duty cycle, 0–100 (pwm mode). */
  duty?: number;
}

/** A ReactFlow node carrying DigiSim node data. */
export type DigiNode = Node<NodeData>;

/** A ReactFlow edge (wire) in a DigiSim circuit. */
export type DigiEdge = Edge;

/** Schematic glyph keys understood by GateShell's SYMBOLS map. */
export type GlyphType =
  | 'and'
  | 'or'
  | 'not'
  | 'nand'
  | 'nor'
  | 'xor'
  | 'xnor';

/** Which page the toolbox sidebar is showing (menu = section picker). */
export type SidebarView = 'menu' | 'library';

/** Tabs of the parts list in the sidebar. */
export type PartsTab = 'silicon' | 'passives' | 'logic' | 'custom';

/** Drag payload carried from a sidebar chip to the canvas drop handler. */
export type CanvasDropPayload =
  | { kind: 'palette'; type: string; label: string; subcircuitRef?: string }
  | { kind: 'library'; component: LibraryComponent };

/** Merge new fields into a node's data, keyed by node id. */
export type UpdateNodeData = (id: string, data: Partial<NodeData>) => void;

// ---------------------------------------------------------------------------
// Component props (keep component prop interfaces here, not inline)
// ---------------------------------------------------------------------------

/** Props for the shared gate visual shell. */
export interface GateShellProps {
  type: GlyphType;
  data: NodeData;
  /** Number of input handles to render (1 for NOT, 2 for the rest). */
  inputs?: number;
}

/** Props every gate node component receives from ReactFlow (only `data` is used). */
export interface GateNodeProps {
  data: NodeData;
}

/** Props for the clickable input (toggle-switch) node. */
export interface InputNodeProps {
  id: string;
  data: NodeData;
  updateNodeData: UpdateNodeData;
}

/** Props for the output (LED) node. */
export type OutputNodeProps = Pick<NodeProps<NodeData>, 'data'>;

/** Props for the hardware (library component) node. */
export interface HardwareNodeProps {
  data: NodeData;
  /** Present on interactive hardware nodes (pin config panel). */
  id?: string;
  updateNodeData?: UpdateNodeData;
  /** Persist an edited pin map to the shared library (community parts). */
  onPinsSaved?: (componentId: number, pins: LibraryPin[]) => void;
}

/** Where an analog terminal's handle sits on the node. */
export type TerminalSide = 'left' | 'right' | 'top' | 'bottom';

/** One electrical terminal of an analog part. */
export interface AnalogTerminal {
  /** Electrical terminal name matched by the MNA solver ('anode', 'pos', …). */
  terminal: string;
  side: TerminalSide;
}

/** Props for the shared analog part shell (glyph + terminals + readout). */
export interface AnalogShellProps {
  data: NodeData;
  glyph: ReactNode;
  terminals: AnalogTerminal[];
  /** Live measurement line under the label, e.g. '13.6 mA'. */
  readout?: string;
  /** Fires on glyph click (switch toggle). */
  onGlyphClick?: () => void;
  /** Parameter editor row (value inputs / sliders). */
  children?: ReactNode;
}

/** Props for interactive analog part nodes (can edit their own params). */
export interface AnalogNodeProps {
  id: string;
  data: NodeData;
  updateNodeData: UpdateNodeData;
}

/** Props for the sidebar sample-image gallery. */
export interface SampleImagesProps {
  images: string[];
  onImageSelect: (url: string) => void;
}

/** Props for the floating multi-selection toolbar. */
export interface SelectionToolbarProps {
  /** Nodes to float above: the selected parts, or the ends of the selected wires. */
  anchorNodes: DigiNode[];
  viewport: Viewport;
  onDelete: () => void;
  /** Left out when only wires are selected. */
  onDuplicate?: () => void;
  /** Only for two parts or more. */
  onCombine?: () => void;
  /** Only for one element: look inside. */
  onOpen?: () => void;
}

/** Props for the full-screen camera capture modal. */
export interface CameraCaptureProps {
  onCapture: (blob: Blob) => void;
  onClose: () => void;
  onFallback: () => void;
}

/** Review selections for one detected symbol. */
export interface DetectionRow {
  id: string;
  type: CircuitNodeType;
  keep: boolean;
}

/** Props for the low-confidence detection review dialog. */
export interface DetectionReviewProps {
  payload: CircuitExportJSON;
  onConfirm: (rows: DetectionRow[]) => void;
  onCancel: () => void;
}

/** Detector terminals and optional seeded cell for one canvas symbol. */
export interface ImportSymbol {
  label: string;
  cell?: string;
  analog?: string[];
  inputs?: string[];
  outputs?: string[];
}

/** A traced terminal, with undefined for unavailable edge directions. */
export interface ImportTerminal {
  node: DigiNode;
  pin: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

/** Canvas graph ready for placement by App. */
export interface GeneratedCircuit {
  nodes: DigiNode[];
  edges: DigiEdge[];
}

/** Raw browser detector box (including its center and corners) in image pixels. */
export interface YoloDetection {
  className: string;
  nodeType: YoloNodeType;
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Rectangle occupied by the resized image in a model input tensor. */
export interface YoloImageTransform {
  resizedWidth: number;
  resizedHeight: number;
  left: number;
  top: number;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

/** Value exposed by the auth context / useAuth hook. */
export interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  /** True once it is known that nobody is signed in. */
  isGuest: boolean;
  /** Whether the sign-in card is showing over the canvas. */
  signInOpen: boolean;
  openSignIn: () => void;
  closeSignIn: () => void;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

// ---------------------------------------------------------------------------
// Circuit analysis (netlist + truth tables)
// ---------------------------------------------------------------------------

/** One independent circuit = a connected component of the node graph. */
export interface Circuit {
  id: string;
  /** Human label, e.g. "Circuit 1". */
  name: string;
  nodeIds: string[];
  inputIds: string[];
  outputIds: string[];
}

/** What the simulation says about one pin. A voltage is never turned into a 0 or 1. */
export type Reading =
  | { kind: 'level'; level: 0 | 1 }
  | { kind: 'voltage'; volts: number }
  /**
   * 'floating': nothing drives it. 'undefined': it has no single answer, as when two outputs fight
   * or a latch was never set. 'notSimulated': no solver can handle this part of the circuit.
   */
  | { kind: 'unknown'; why: 'floating' | 'undefined' | 'notSimulated' };

/** A single column (input or output) in a truth table. */
export interface TruthTableColumn {
  /** Source/output node id. */
  id: string;
  label: string;
}

/** One row: input value assignment → resulting output values. */
export interface TruthTableRow {
  inputs: (0 | 1)[];
  outputs: Reading[];
}

/** A fully enumerated truth table for one circuit. */
export interface TruthTable {
  inputs: TruthTableColumn[];
  outputs: TruthTableColumn[];
  rows: TruthTableRow[];
  /** True when the input count exceeded the enumeration cap (rows omitted). */
  truncated: boolean;
}

/** One line of a netlist: a gate or output and the nets it connects. */
export interface NetlistComponent {
  /** Reference designator, e.g. "U1" or "OUT1". */
  ref: string;
  /** Uppercased component type, e.g. "ANDGATE". */
  type: string;
  /** Net names feeding this component's inputs. */
  inputs: string[];
  /** Net name this component drives, or null for sinks (outputs). */
  output: string | null;
}

/** The netlist for a single circuit, both structured and rendered. */
export interface NetlistCircuit {
  circuitId: string;
  name: string;
  /** Input net names (the circuit's primary inputs). */
  inputs: string[];
  components: NetlistComponent[];
  /** Ready-to-copy multi-line text rendering. */
  text: string;
}

/** Clean, portable component entry for the JSON view. */
export interface CircuitGraphComponent {
  id: string;
  type: string;
  label: string;
  x: number;
  y: number;
}

/** Clean, portable connection entry for the JSON view. */
export interface CircuitGraphConnection {
  from: string;
  to: string;
  fromPort: string | null;
  toPort: string | null;
}

/** Clean circuit graph (mirrors the backend components/connections shape). */
export interface CircuitGraphJSON {
  components: CircuitGraphComponent[];
  connections: CircuitGraphConnection[];
}

/** Both JSON renderings of one circuit for the terminal's Clean/Raw toggle. */
export interface CircuitGraphExport {
  clean: CircuitGraphJSON;
  raw: { nodes: DigiNode[]; edges: DigiEdge[] };
}

// ---------------------------------------------------------------------------
// Netlist export / import (canonical JSON netlist format)
// ---------------------------------------------------------------------------

/** One component entry in the canonical JSON netlist file. */
export interface NetlistExportComponent {
  /** Unique ID for the component, e.g. "and_1". */
  id: string;
  /** Component type token, e.g. "AND_GATE", "INPUT", "OUTPUT". */
  type: string;
  /** Human-readable label from the canvas. */
  label: string;
  /** The part's value: volts, ohms and so on. Left out for parts without one. */
  value?: number;
  /** Optional canvas position — honored on import, omitted on export. */
  x?: number;
  y?: number;
}

/** One connection between two component ports. */
export interface NetlistExportConnection {
  /** Source port, e.g. "in_1.out". */
  from: string;
  /** Target port, e.g. "and_1.in1". */
  to: string;
}

/** Canonical JSON netlist: explicitly declares components and their connections. */
export interface NetlistExportJSON {
  circuit_name: string;
  /** Every component (gates, inputs, outputs) in the circuit. */
  components: NetlistExportComponent[];
  /** Connections between component ports. */
  connections: NetlistExportConnection[];
}

/** Id-agnostic node blueprint produced by parseNetlist (App assigns real ids). */
export interface NetlistImportNode {
  /** Local key unique within the parse result, referenced by import edges. */
  key: string;
  type: string;
  label: string;
  value?: number;
  x: number;
  y: number;
}

/** Id-agnostic edge blueprint produced by parseNetlist. */
export interface NetlistImportEdge {
  sourceKey: string;
  targetKey: string;
  sourceHandle: string | null;
  targetHandle: string | null;
}

/** Successfully parsed netlist ready to be placed on the canvas. */
export interface NetlistImportPayload {
  circuitName: string;
  nodes: NetlistImportNode[];
  edges: NetlistImportEdge[];
}

/** Result of validating + reconstructing a netlist JSON document. */
export type NetlistParseResult =
  | ({ ok: true } & NetlistImportPayload)
  | { ok: false; errors: string[] };

/** Props for the netlist import dialog (file picker + paste textarea). */
export interface NetlistImportDialogProps {
  onImport: (payload: NetlistImportPayload) => void;
  onCancel: () => void;
}

// ---------------------------------------------------------------------------
// Terminal + netlist panels
// ---------------------------------------------------------------------------

/** What a terminal tab renders. */
export type TerminalTabKind = 'truthTable' | 'json' | 'config';

/** Clean vs raw JSON rendering in a JSON tab. */
export type JsonViewMode = 'clean' | 'raw';

/** One tab in the bottom terminal panel. */
export interface TerminalTab {
  id: string;
  title: string;
  kind: TerminalTabKind;
  /** Circuit this tab targets; null for an unconfigured config tab. */
  circuitId: string | null;
  /** Auto tabs (2 per circuit) are not closable; user tabs are. */
  closable: boolean;
}

/** Props for the bottom terminal panel. */
export interface TerminalPanelProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  open: boolean;
  onClose: () => void;
}

/** Props for the right-hand netlist sidebar. */
export interface NetlistPanelProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  open: boolean;
  onToggle: () => void;
  /** Download the whole canvas as a canonical JSON netlist file. */
  onExport: () => void;
  /** Open the netlist import dialog. */
  onImportOpen: () => void;
}

// ---------------------------------------------------------------------------
// Project folders (persistent workspaces)
// ---------------------------------------------------------------------------

/** Circuit state persisted per folder — the raw canvas nodes/edges. */
export interface ProjectState {
  nodes: DigiNode[];
  edges: DigiEdge[];
  /** Only in a stored circuit: the user's own elements it is built from, for another browser. */
  elements?: CustomComponentDefinition[];
}

/** GET /projects/<id> response: folder metadata plus its saved circuit. */
export interface ProjectWithState extends ProjectFolder {
  state: ProjectState;
}

/** Fields accepted by PUT /projects/<id> (rename and/or autosave). */
export interface ProjectPatch {
  name?: string;
  description?: string;
  /** A circuit save must name the revision it was based on. */
  state?: ProjectState;
  revision?: number;
}

/** The folder currently open in the editor. */
export interface ActiveProject {
  id: number;
  name: string;
}

/** Autosave lifecycle shown in the navbar project chip. */
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';

/** Typed client for the /projects endpoints (returned by useProjects). */
export interface ProjectsApi {
  list: () => Promise<ProjectFolder[]>;
  create: (name: string, description: string, state?: ProjectState) => Promise<ProjectFolder>;
  get: (id: number) => Promise<ProjectWithState>;
  /** keepalive lets the final flush survive page unload. */
  update: (id: number, patch: ProjectPatch, keepalive?: boolean) => Promise<ProjectFolder>;
  remove: (id: number) => Promise<void>;
}

/** Props for the full-screen projects (folder list / create) modal. */
export interface ProjectsModalProps {
  /** Folder currently open in the editor, to highlight its card. */
  activeProjectId: number | null;
  onOpenProject: (folder: ProjectFolder) => void;
  /** Create a project and open it, starting empty or with what is on the canvas. */
  onCreateProject: (name: string, description: string, keepCanvas: boolean) => Promise<void>;
  onProjectRenamed: (folder: ProjectFolder) => void;
  onProjectDeleted: (id: number) => void;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Component library + project inventory (open-set recognition, R1)
// ---------------------------------------------------------------------------

/** Fields accepted when creating/updating an inventory row. */
export interface InventoryDraft {
  designator?: string;
  name: string;
  qty?: number;
  value?: string;
  library_component_id?: number | null;
}

/** Typed client for the /library and /projects/<id>/inventory endpoints. */
export interface LibraryApi {
  /** Full catalog (optionally one category) for the placement palette. */
  list: (category?: string) => Promise<LibraryComponent[]>;
  search: (query: string) => Promise<LibrarySearchResult[]>;
  getComponent: (id: number) => Promise<LibraryComponentDetail>;
  createComponent: (canonicalName: string) => Promise<LibraryComponent>;
  /** Replace the pins of a component you created (canvas pin editor). */
  updatePins: (componentId: number, pins: LibraryPin[]) => Promise<LibraryComponent>;
  enrollImage: (componentId: number, file: File) => Promise<EnrollResponse>;
  removeImage: (imageId: number) => Promise<void>;
  /** URL for an enrolled image (cookie-authenticated <img> source). */
  imageUrl: (imageId: number) => string;
  listInventory: (folderId: number) => Promise<InventoryItem[]>;
  addInventory: (folderId: number, items: InventoryDraft[]) => Promise<InventoryItem[]>;
  updateInventory: (
    folderId: number,
    itemId: number,
    patch: Partial<InventoryDraft>
  ) => Promise<InventoryItem>;
  deleteInventory: (folderId: number, itemId: number) => Promise<void>;
}

/** Props for the project inventory modal. */
export interface InventoryModalProps {
  folderId: number;
  projectName: string;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Sign-in card
// ---------------------------------------------------------------------------

/** Login form mode. */
export type LoginMode = 'login' | 'signup';

/** Props for the login page's floating-label input field. */
export interface GlassFieldProps {
  id: string;
  type: string;
  label: string;
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  autoComplete: string;
  minLength?: number;
}

// ---------------------------------------------------------------------------
// SPICE Netlister & Non-Linear Solver (Checkpoint 3)
// ---------------------------------------------------------------------------

/** SPICE Netlist export options. */
export interface NetlistSpiceOptions {
  format?: 'spice' | 'spectre';
  title?: string;
  includeModels?: boolean;
}

/** Non-linear SPICE solver outputs per component node. */
export interface SpiceOutputs extends AnalogOutputs {
  vgs?: number;
  vds?: number;
  vsb?: number;
  id?: number;
  region?: import('./pdk').OperatingRegion;
  powerMw?: number;
}

/** Props for the Falstad green-dot current flow canvas overlay. */
export interface FalstadFlowOverlayProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  simOutputs?: Map<string, AnalogOutputs | SpiceOutputs>;
}

// ---------------------------------------------------------------------------
// DigiCopilot AI HUD & 3D PCB View (Checkpoint 4)
// ---------------------------------------------------------------------------

/** DigiCopilot active HUD tab. */
export type DigiCopilotTab = 'synthesis' | 'routing' | 'sizing';

/** Starting transistor sizes from a rule of thumb. */
export interface WlSuggestion {
  techNode: string;
  wpNm: number;
  wnNm: number;
  ratio: number;
}

/** Props for the DigiCopilot HUD panel. */
export interface DigiCopilotPanelProps {
  nodes: DigiNode[];
  open: boolean;
  onClose: () => void;
  /** Replace the canvas with a synthesized schematic; returns false when the replace was declined. */
  onApplySchematic?: (nodes: DigiNode[], edges: DigiEdge[]) => boolean;
  /** Move the current nodes into a new layout; returns false when the move was refused. */
  onArrangeNodes?: (nodes: DigiNode[]) => boolean;
}

/** 3D PCB layer visibility options. */
export interface Pcb3DLayerVisibility {
  topCopper: boolean;
  bottomCopper: boolean;
  silkscreen: boolean;
  substrate: boolean;
  components3D: boolean;
}

/** Props for the WebGL 3D PCB Viewer component. */
export interface Pcb3DViewerProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  open: boolean;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Circuit Gallery Showcase & Interactive Onboarding Tour (UX)
// ---------------------------------------------------------------------------

/** Sample circuit categories in the Showcase gallery. */
export type SampleCircuitCategory = 'all' | 'cmos' | 'analog' | 'digital' | 'rf';

/** Difficulty level badge for sample circuits. */
export type SampleCircuitDifficulty = 'Beginner' | 'Intermediate' | 'Advanced';

/** Size of a sample circuit, shown on its card. */
export interface SampleCircuitStats {
  nodes: number;
  edges: number;
}

/** Pre-configured, 1-click playable sample circuit definition. */
export interface SampleCircuit {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  techNode: import('./pdk').TechNode | string;
  category: SampleCircuitCategory;
  difficulty: SampleCircuitDifficulty;
  badgeColor: string;
  icon: string;
  stats: SampleCircuitStats;
  features: string[];
  nodes: DigiNode[];
  edges: DigiEdge[];
}

/** Props for the Circuit Gallery Showcase modal dialog. */
export interface CircuitGalleryModalProps {
  open: boolean;
  onClose: () => void;
  onLoadCircuit: (circuit: SampleCircuit) => void;
}

/** Definition for one onboarding spotlight tour step. */
export interface TourStep {
  step: number;
  title: string;
  tag: string;
  description: string;
  highlights: string[];
  icon: string;
  previewType: 'palette' | 'mosfet' | 'falstad' | 'copilot' | 'pcb3d';
}

/** Props for the 60-second interactive guided onboarding tour modal. */
export interface InteractiveTourModalProps {
  open: boolean;
  onClose: () => void;
  onOpenGallery?: () => void;
}

// ---------------------------------------------------------------------------
// Live Probing & Interactive Diagnostics
// ---------------------------------------------------------------------------

/** Probed electrical readings extracted from a wire or node terminal. */
export interface ProbedElectricalState {
  targetType: 'wire' | 'terminal' | 'node';
  targetId: string;
  label: string;
  subLabel?: string;
  /** Volts to ground, or across the part when its body is probed; missing without a solved value. */
  voltage?: number;
  /** Amps, missing when unsolved or when the current in this wire is not known. */
  current?: number;
  /** Missing for the body of an analog part, which has no level. */
  logicState?: '0' | '1' | 'X' | 'Z';
  operatingRegion?: import('./pdk').OperatingRegion;
  history: number[];
  vdd?: number;
  resistance?: number;
  simWarning?: string;
}

/** Props for the Interactive Probe Tooltip component. */
export interface InteractiveProbeTooltipProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  vdd?: number;
  visible?: boolean;
}

/** Transistor operating region counts summary. */
export interface TransistorRegionSummary {
  nmos: { saturation: number; triode: number; cutoff: number; total: number };
  pmos: { saturation: number; triode: number; cutoff: number; total: number };
  summaryText: string;
}

/** Diagnostic issue detected by the Circuit Health monitor. */
export interface CircuitHealthIssue {
  id: string;
  type: 'floating_node' | 'floating_input' | 'untied_bulk' | 'overcurrent' | 'driver_conflict' | 'missing_element';
  message: string;
  nodeId?: string;
  handleId?: string;
  edgeId?: string;
}

/** Props for the Circuit Health & Convergence Diagnostic Ribbon. */
export interface CircuitHealthBarProps {
  nodes: DigiNode[];
  edges: DigiEdge[];
  onAutoFix?: (fixedNodes: DigiNode[], fixedEdges: DigiEdge[]) => void;
  /** True while the simulation is stopped. */
  paused?: boolean;
  /** Megahertz of the fastest clock in the circuit, which is shown in slow motion. */
  fastestClock?: number;
}

/** State inside a placed element, by the id of the part that holds it. */
export type ElementMemory = Record<string, Pick<NodeData, 'value' | 'memory'>>;

/** A connection of a user's element. Its id is that of the symbol inside that it stands for. */
export interface ElementPin {
  id: string;
  label: string;
  type: 'INPUT' | 'OUTPUT' | 'BIDIRECTIONAL';
  side: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM';
  bitWidth?: number;
}

/** Outline of an element's symbol. */
export type ElementShape = 'RECTANGLE' | 'DIP_CHIP' | 'TRIANGLE';

/** Definition for user-created custom hierarchical components. */
export interface CustomComponentDefinition {
  id: string;
  name: string;
  description?: string;
  category: string;
  pins: ElementPin[];
  subcircuit: {
    nodes: DigiNode[];
    edges: DigiEdge[];
  };
  symbolShape?: ElementShape;
  /** Taken out of My Library, but kept because circuits may still use it. */
  deleted?: boolean;
  createdAt: string;
  updatedAt: string;
}
