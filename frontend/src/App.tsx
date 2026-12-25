/**
 * @file App.tsx
 * @description Root application component — owns all node/edge state and wires together
 * the ReactFlow canvas, logic simulation, and saved work. Renders the
 * circuit-lab UI: a collapsible schematic palette sidebar (click or drag to add),
 * signal-aware animated wires, and multi-select tools.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactFlow, {
  MiniMap,
  ControlButton,
  Controls,
  Background,
  BackgroundVariant,
  ConnectionMode,
  ReactFlowProvider,
  SelectionMode,
  useNodesState,
  useEdgesState,
} from 'reactflow';
import type {
  EdgeChange,
  NodeChange,
  ReactFlowInstance,
  Viewport,
} from 'reactflow';

import 'reactflow/dist/style.css';
import './App.css';

import SelectionToolbar from './components/SelectionToolbar';
import InspectorPanel from './components/InspectorPanel';
import { useIsTouch } from './hooks/useIsTouch';
import { ANALOG_DEFAULT_DATA } from './logic/analogDefaults';

import { useNodeTypes } from './hooks/useNodeTypes';
import { useCircuitHistory } from './hooks/useCircuitHistory';
import { useWiring } from './hooks/useWiring';
import { drawnWires } from './components/canvas/drawnWires';
import { WireEdge } from './components/canvas/WireEdge';
import { WireGuide } from './components/canvas/WireGuide';
import { newId, reserveIds } from './logic/circuitIds';
import { duplicate, remove, settleJunctions } from './logic/wiring/editWires';
import { isJunction } from './logic/wiring/pins';

import { CellRegistry } from './logic/hierarchy/CellRegistry';

import { useLogicSimulation } from './hooks/useLogicSimulation';
import { readingsDiffer } from './logic/simulation';
import { useAuth } from './hooks/useAuth';
import { useLibrary } from './hooks/useLibrary';
import { PackageSubcircuitModal } from './components/PackageSubcircuitModal';

import TerminalPanel from './components/TerminalPanel';
import NetlistPanel from './components/NetlistPanel';
import NetlistImportDialog from './components/NetlistImportDialog';
import ProjectsModal from './components/ProjectsModal';
import InventoryModal from './components/InventoryModal';
import Sidebar from './components/Sidebar';
import FalstadFlowOverlay from './components/canvas/FalstadFlowOverlay';
import InteractiveProbeTooltip from './components/canvas/InteractiveProbeTooltip';
import CircuitHealthBar from './components/hud/CircuitHealthBar';
import DigiCopilotPanel from './components/hud/DigiCopilotPanel';
import Pcb3DViewer from './components/canvas/Pcb3DViewer';
import CircuitGalleryModal from './components/showcase/CircuitGalleryModal';
import InteractiveTourModal from './components/onboarding/InteractiveTourModal';
import CommandPaletteModal from './components/palette/CommandPaletteModal';
import HotkeyCheatsheetModal, { HotkeyFloatingTrigger } from './components/hud/HotkeyCheatsheetModal';
import ComponentPropertiesModal from './components/hud/ComponentPropertiesModal';
import { exportNetlist } from './logic/netlistIO';
import { downloadGerberFile } from './logic/gerberExport';
import { downloadSpiceNetlist, downloadSpectreNetlist } from './logic/simulation/netlistSpice';
import { ensureStandardCellsSeeded } from './logic/library/standardCells';
import {
  readDraft,
  readLastProject,
  readUnsaved,
  saveDraft,
  saveLastProject,
  saveUnsaved,
  toStoredCircuit,
} from './logic/localWork';
import { ProjectRequestError, useProjects } from './hooks/useProjects';
import type { TechNode } from './types/pdk';
import type {
  ActiveProject,
  CanvasDropPayload,
  CustomComponentDefinition,
  DigiEdge,
  DigiNode,
  LibraryComponent,
  NetlistImportPayload,
  PaletteEntry,
  ProjectFolder,
  ProjectState,
  SampleCircuit,
  SaveStatus,
  ScreenshotCanvasState,
  SidebarView,
  UpdateNodeData,
} from './types';

const initialNodes: DigiNode[] = [
  { id: '1', position: { x: 0, y: 0 }, data: { label: 'Input A', value: 0 }, type: 'input' },
  { id: '2', position: { x: 0, y: 160 }, data: { label: 'Input B', value: 0 }, type: 'input' },
  { id: '4', position: { x: 520, y: 78 }, data: { label: 'Output', value: 0 }, type: 'output' },
];

const initialEdges: DigiEdge[] = [];

const screenshotCapture = process.env.NODE_ENV === 'development'
  && process.env.REACT_APP_SCREENSHOT_CAPTURE === '1';

const edgeTypes = { wire: WireEdge };

/** Autosave debounce: how long the canvas must be quiet before a save fires. */
const AUTOSAVE_MS = 1500;
/** Longest a change waits when the canvas never goes quiet, as with a blinking board. */
const AUTOSAVE_MAX_WAIT_MS = 10000;
/** Wait before trying a failed save again. */
const RETRY_MS = 8000;
/** How often the canvas is kept in this browser while no project is open. */
const DRAFT_MS = 400;

/** Shown when an edit is attempted while viewing the inside of a cell. */
const CELL_READ_ONLY_MESSAGE =
  'Cell views are read-only: edits inside a cell are not saved, but simulation controls stay live. Go back to the Top Level Canvas to edit.';

/** One level of cell navigation: the canvas that was showing before entering the cell. */
type HierarchyLevel = { label: string; cellName: string; nodes: DigiNode[]; edges: DigiEdge[] };

/** Canvas changes that only reflect selection or measured size, never an edit. */
const isViewOnlyChange = (change: NodeChange | EdgeChange): boolean =>
  change.type === 'select' || change.type === 'dimensions';

/**
 * Human-readable label for the project autosave indicator.
 * @param status - Current autosave state
 * @returns Short label, or empty when there is nothing to report
 */
const describeSaveStatus = (status: SaveStatus): string => {
  if (status === 'saving') return 'Saving…';
  if (status === 'saved') return 'Saved';
  if (status === 'error') return 'Not saved yet';
  if (status === 'conflict') return 'Changed elsewhere';
  return '';
};

/** Sidebar palette definition: gate chips rendered with their schematic glyphs. */
/** Analog parts palette: chip metadata + fresh-node parameter defaults. */
const ANALOG_PALETTE: { type: string; label: string; name: string; hint: string }[] = [
  { type: 'vsource', label: 'Voltage Source', name: 'Source', hint: '5V DC' },
  { type: 'ground', label: 'Ground', name: 'GND', hint: '0V reference' },
  { type: 'clockSource', label: 'Clock Generator', name: 'Clock', hint: '10 MHz Pulse' },
  { type: 'resistor', label: 'Resistor', name: 'Resistor', hint: '220Ω' },
  { type: 'capacitor', label: 'Capacitor', name: 'Capacitor', hint: '10 pF' },
  { type: 'inductor', label: 'Inductor', name: 'Inductor', hint: '100 nH' },
  { type: 'led', label: 'LED', name: 'LED', hint: 'glows by current' },
  { type: 'analogSwitch', label: 'Switch', name: 'Switch', hint: 'click to toggle' },
  { type: 'potentiometer', label: 'Potentiometer', name: 'Pot', hint: '10kΩ' },
  { type: 'nmos', label: 'NMOS Transistor', name: 'NMOS', hint: '4-Terminal MOSFET' },
  { type: 'pmos', label: 'PMOS Transistor', name: 'PMOS', hint: '4-Terminal MOSFET' },
  { type: 'bjtNpn', label: 'NPN BJT', name: 'BJT NPN', hint: 'Bipolar Transistor' },
  { type: 'bjtPnp', label: 'PNP BJT', name: 'BJT PNP', hint: 'Bipolar Transistor' },
  { type: 'subckt', label: 'Sub-Circuit Block', name: 'Subckt', hint: 'OpenAccess Subckt' },
];

/**
 * Transistor-first: ready-made gate primitives are no longer offered as
 * palette primitives. This legacy list is kept empty on purpose — old
 * `andGate`/`nandGate`/… node types still render and simulate (hidden
 * compatibility path for saved circuits), but users build from NMOS/PMOS +
 * supply/inputs/outputs and reuse transistor-built cells from My Library.
 */
const GATE_PALETTE: PaletteEntry[] = [];

function App(): React.ReactElement {
  const [draft] = useState(() => {
    const kept = readDraft();
    if (kept) reserveIds(kept);
    return kept;
  });
  // Raw canvas setters: only navigation (entering/leaving cells), simulation
  // results and stimulus, and whole-project replacement may use these directly.
  // Every edit goes through the guarded setNodes/setEdges below, or checks
  // refuseCellEdit itself before writing (DigiCopilot auto-arrange).
  const [nodes, setCanvasNodes, applyNodeChanges] = useNodesState(draft?.nodes ?? initialNodes);
  const [edges, setCanvasEdges, applyEdgeChanges] = useEdgesState(draft?.edges ?? initialEdges);
  const [notice, setNotice] = useState<string | null>(null);

  // Cell navigation. Each entry is the canvas shown before entering a cell, so
  // the first entry is always the root circuit: the one a project saves.
  const [hierarchyStack, setHierarchyStack] = useState<HierarchyLevel[]>([]);
  const inCell = hierarchyStack.length > 0;
  const inCellRef = useRef(inCell);
  inCellRef.current = inCell;
  const rootNodes = inCell ? hierarchyStack[0].nodes : nodes;
  const rootEdges = inCell ? hierarchyStack[0].edges : edges;

  /**
   * Refuse an edit while a cell is open: its insides are a read-only view that
   * is never written back, so accepting the edit would silently drop it later.
   * @returns True when the edit was refused
   */
  const refuseCellEdit = useCallback((): boolean => {
    if (!inCellRef.current) return false;
    setNotice(CELL_READ_ONLY_MESSAGE);
    return true;
  }, []);

  const setNodes = useCallback<typeof setCanvasNodes>(
    (update) => {
      if (!refuseCellEdit()) setCanvasNodes(update);
    },
    [refuseCellEdit, setCanvasNodes]
  );
  const setEdges = useCallback<typeof setCanvasEdges>(
    (update) => {
      if (!refuseCellEdit()) setCanvasEdges(update);
    },
    [refuseCellEdit, setCanvasEdges]
  );
  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      if (inCellRef.current) {
        const viewOnly = changes.filter(isViewOnlyChange);
        if (viewOnly.length < changes.length) refuseCellEdit();
        if (viewOnly.length > 0) applyNodeChanges(viewOnly);
        return;
      }
      applyNodeChanges(changes);
    },
    [applyNodeChanges, refuseCellEdit]
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      if (inCellRef.current) {
        const viewOnly = changes.filter(isViewOnlyChange);
        if (viewOnly.length < changes.length) refuseCellEdit();
        if (viewOnly.length > 0) applyEdgeChanges(viewOnly);
        return;
      }
      applyEdgeChanges(changes);
    },
    [applyEdgeChanges, refuseCellEdit]
  );

  /** Leave any open cell and show the root circuit again. */
  const exitToRoot = useCallback(() => {
    if (hierarchyStack.length === 0) return;
    setCanvasNodes(hierarchyStack[0].nodes);
    setCanvasEdges(hierarchyStack[0].edges);
    setHierarchyStack([]);
  }, [hierarchyStack, setCanvasNodes, setCanvasEdges]);

  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);

  useEffect(() => {
    if (!screenshotCapture || !rfInstance) return;
    /** Load a generated fixture into the real canvas at one CSS pixel per flow unit. */
    const loadScreenshotCanvas = (event: Event): void => {
      const { nodes, edges } = (event as CustomEvent<ScreenshotCanvasState>).detail;
      setCanvasNodes(nodes);
      setCanvasEdges(edges);
      rfInstance.setViewport({ x: 0, y: 0, zoom: 1 });
    };
    window.addEventListener('digisim:screenshot-canvas', loadScreenshotCanvas);
    return () => window.removeEventListener('digisim:screenshot-canvas', loadScreenshotCanvas);
  }, [rfInstance, setCanvasNodes, setCanvasEdges]);
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const { user, isGuest, openSignIn, logout } = useAuth();
  const [touchSelectMode, setTouchSelectMode] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Desktop toolbox: pinned = stays in layout; peek = hover overlay via ☰.
  const [sidebarPinned, setSidebarPinned] = useState(true);
  const [sidebarPeek, setSidebarPeek] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(250);
  const [sidebarView, setSidebarView] = useState<SidebarView>('menu');
  const sidebarPeekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [terminalOpen, setTerminalOpen] = useState(false);
  // On a phone the netlist covers the canvas, so it starts closed there.
  const [netlistOpen, setNetlistOpen] = useState(() => window.innerWidth > 768);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [pcb3dOpen, setPcb3dOpen] = useState(false);
  const [netlistImportOpen, setNetlistImportOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [hotkeyCheatsheetOpen, setHotkeyCheatsheetOpen] = useState(false);
  const [propModalOpen, setPropModalOpen] = useState(false);
  const [packageNodes, setPackageNodes] = useState<DigiNode[] | null>(null);
  const [selectedPropNode, setSelectedPropNode] = useState<DigiNode | null>(null);
  const [exportDropdownOpen, setExportDropdownOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<'file' | 'simulate' | 'tools' | 'help' | null>(null);
  const [activeTechNode, setActiveTechNode] = useState<TechNode>('180nm');
  const [isSimulating, setIsSimulating] = useState(true);
  const [wireMode, setWireMode] = useState(false);
  const [probeMode, setProbeMode] = useState(false);
  const [activeProject, setActiveProject] = useState<ActiveProject | null>(null);

  /**
   * Ask before an action replaces the whole circuit of an open project, then
   * leave any open cell so the replacement lands on the root circuit. Callers
   * write the replacement with the raw canvas setters.
   * @param action - What is about to replace the circuit, e.g. "Loading an example"
   * @returns False when the user chose to keep the project unchanged
   */
  const confirmReplaceRoot = useCallback(
    (action: string): boolean => {
      if (
        activeProject &&
        rootNodes.length > 0 &&
        !window.confirm(
          `${action} replaces the circuit saved in project "${activeProject.name}". Replace it?`
        )
      ) {
        return false;
      }
      setHierarchyStack([]);
      return true;
    },
    [activeProject, rootNodes.length]
  );

  /** The canvas as last rendered: the root circuit, or the inside of an open cell. */
  const canvasCircuit = useRef<ProjectState>({ nodes, edges });
  canvasCircuit.current = { nodes, edges };
  const replaceCircuit = useCallback(
    (circuit: ProjectState) => {
      reserveIds(circuit);
      setNodes(circuit.nodes);
      setEdges(circuit.edges);
    },
    [setNodes, setEdges]
  );
  const { checkpoint, undo, redo, reset: resetHistory, canUndo, canRedo } = useCircuitHistory(canvasCircuit, replaceCircuit);
  /** Change the circuit as one step that undo takes back. A cell view cannot be edited. */
  const editCircuit = useCallback(
    (circuit: ProjectState) => {
      if (refuseCellEdit()) return;
      checkpoint();
      replaceCircuit(circuit);
    },
    [refuseCellEdit, checkpoint, replaceCircuit]
  );

  const handleSwitchPDK = useCallback((techNode: TechNode) => {
    setActiveTechNode(techNode);
    setNodes((nds) =>
      nds.map((node) => {
        if (node.type === 'nmos' || node.type === 'pmos') {
          return {
            ...node,
            data: {
              ...node.data,
              techNode,
            },
          };
        }
        return node;
      })
    );
  }, [setNodes]);

  const handleSpiceExport = useCallback(() => {
    const name =
      activeProject?.name.replace(/[^\w\- ]+/g, '').trim() || 'digisim_circuit';
    downloadSpiceNetlist(nodes, edges, name);
    setExportDropdownOpen(false);
  }, [nodes, edges, activeProject]);

  const handleSpectreExport = useCallback(() => {
    const name =
      activeProject?.name.replace(/[^\w\- ]+/g, '').trim() || 'digisim_circuit';
    downloadSpectreNetlist(nodes, edges, name);
    setExportDropdownOpen(false);
  }, [nodes, edges, activeProject]);

  const handleGerberExport = useCallback(() => {
    const name =
      activeProject?.name.replace(/[^\w\- ]+/g, '').trim() || 'digisim_top_copper';
    downloadGerberFile(nodes, edges, name);
    setExportDropdownOpen(false);
  }, [nodes, edges, activeProject]);

  useEffect(() => {
    const handleDrilldown = (e: Event) => {
      const customEvent = e as CustomEvent;
      const { componentId } = customEvent.detail;
      
      const raw = localStorage.getItem('customComponents');
      if (raw) {
        const comps = JSON.parse(raw);
        const def = comps.find((c: {id: string; name: string; subcircuit: {nodes: DigiNode[]; edges: DigiEdge[]}}) => c.id === componentId);
        if (def) {
          setHierarchyStack(s => [...s, { label: def.name, cellName: def.name, nodes, edges }]);
          setCanvasNodes(def.subcircuit.nodes);
          setCanvasEdges(def.subcircuit.edges);
        }
      }
    };
    window.addEventListener('digisim:drilldown_digital', handleDrilldown);
    return () => window.removeEventListener('digisim:drilldown_digital', handleDrilldown);
  }, [nodes, edges, setCanvasNodes, setCanvasEdges]);

  useEffect(() => {
    const handleOpenProps = (e: Event) => {
      if (refuseCellEdit()) return;
      const customEvent = e as CustomEvent<{ nodeId: string }>;
      const targetNode = nodes.find((n) => n.id === customEvent.detail?.nodeId);
      if (targetNode) {
        setSelectedPropNode(targetNode);
        setPropModalOpen(true);
      }
    };
    window.addEventListener('digisim:open-node-properties', handleOpenProps);
    return () => window.removeEventListener('digisim:open-node-properties', handleOpenProps);
  }, [nodes, refuseCellEdit]);

  // Close menus when clicking outside
  useEffect(() => {
    const closeMenus = () => {
      setActiveMenu(null);
      setExportDropdownOpen(false);
    };
    window.addEventListener('click', closeMenus);
    return () => window.removeEventListener('click', closeMenus);
  }, []);

  // Check on initial mount whether the user has completed the onboarding tour

  useEffect(() => {
    try {
      const tourSeen = localStorage.getItem('digisim_tour_completed');
      // Someone with a circuit in this browser has been here before.
      if (!tourSeen && !draft) {
        const timer = setTimeout(() => setTourOpen(true), 800);
        return () => clearTimeout(timer);
      }
    } catch {
      /* ignore storage access errors in restricted environments */
    }
  }, [draft]);

  /**
   * Load a curated sample circuit into the ReactFlow schematic canvas.
   * @param circuit - Selected sample circuit metadata, nodes, and edges
   */
  const handleLoadSampleCircuit = useCallback(
    (circuit: SampleCircuit) => {
      const newNodes = circuit.nodes.map((n) => ({
        ...n,
        position: { ...n.position },
        data: { ...n.data },
      }));
      const newEdges = circuit.edges.map((e) => ({ ...e }));

      if (!confirmReplaceRoot(`Loading the "${circuit.title}" example`)) return;
      reserveIds({ nodes: newNodes, edges: newEdges });
      setCanvasNodes(newNodes);
      setCanvasEdges(newEdges);
      setGalleryOpen(false);

      setTimeout(() => {
        rfInstance?.fitView({ padding: 0.15 });
      }, 60);
    },
    [rfInstance, setCanvasNodes, setCanvasEdges, confirmReplaceRoot]
  );

  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** When the oldest change still waiting for the autosave was made. */
  const waitingSince = useRef<number | null>(null);
  const projectsApi = useProjects();
  /** What the server last confirmed for the open project. */
  const savedJson = useRef('');
  const revision = useRef(0);
  /** Saves run one after another, so each one names the revision the last one produced. */
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [conflict, setConflict] = useState<ProjectFolder | null>(null);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const [openingProject, setOpeningProject] = useState(false);
  const libraryApi = useLibrary();
  const [libraryComponents, setLibraryComponents] = useState<LibraryComponent[]>([]);
  const isTouch = useIsTouch();
  const { simulateCircuit } = useLogicSimulation();

  const handleDrillDown = useCallback(
    (cellName: string, params: Record<string, number | string>) => {
      const instantiated = CellRegistry.instantiateSchematic(cellName, params, `sub_${Date.now()}`);
      if (instantiated.nodes.length === 0) {
        alert(`No schematic view found for cell '${cellName}'.`);
        return;
      }
      setHierarchyStack((prev) => [
        ...prev,
        { label: cellName, cellName, nodes, edges },
      ]);
      setCanvasNodes(instantiated.nodes);
      setCanvasEdges(instantiated.edges);
      setTimeout(() => rfInstance?.fitView({ padding: 0.15 }), 60);
    },
    [nodes, edges, setCanvasNodes, setCanvasEdges, rfInstance]
  );



  useEffect(() => {
    const onCustomDrillDown = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail && detail.cellName) {
        handleDrillDown(detail.cellName, detail.params || {});
      }
    };
    window.addEventListener('digisim:drilldown', onCustomDrillDown);
    return () => window.removeEventListener('digisim:drilldown', onCustomDrillDown);
  }, [handleDrillDown]);

  const handlePopHierarchy = useCallback(() => {
    if (hierarchyStack.length === 0) return;
    const previous = hierarchyStack[hierarchyStack.length - 1];
    setHierarchyStack((prev) => prev.slice(0, prev.length - 1));
    setCanvasNodes(previous.nodes);
    setCanvasEdges(previous.edges);
    setTimeout(() => rfInstance?.fitView({ padding: 0.15 }), 60);
  }, [hierarchyStack, setCanvasNodes, setCanvasEdges, rfInstance]);

  /**
   * Persist a packaged or AI-synthesized component to the personal library
   * (localStorage registry shared with the simulation solver) and notify the
   * library panel to reload.
   * @param def - Custom component definition to save
   */
  const handleSaveCustomComponent = useCallback((def: CustomComponentDefinition) => {
    try {
      ensureStandardCellsSeeded();
      const raw = localStorage.getItem('customComponents');
      const existing = raw ? (JSON.parse(raw) as CustomComponentDefinition[]) : [];
      // Keep only wires fully inside the packaged selection so reused
      // cells simulate standalone (external canvas wires stay outside).
      const keptIds = new Set(def.subcircuit.nodes.map((n) => n.id));
      const internalEdges = def.subcircuit.edges.filter(
        (e) => keptIds.has(e.source) && keptIds.has(e.target)
      );
      const clean: CustomComponentDefinition = {
        ...def,
        subcircuit: { nodes: def.subcircuit.nodes, edges: internalEdges },
      };
      const unique = Array.from(
        new Map([...existing, clean].map((item) => [item.id, item])).values()
      );
      localStorage.setItem('customComponents', JSON.stringify(unique));
    } catch {
      /* storage unavailable — the modal still closes */
    }
    window.dispatchEvent(new Event('digisim:library_updated'));
  }, []);

  // Transistor-first seed: standard cells (NOT/NAND/NOR/AND/OR/XOR) built
  // from transistors, so My Library starts with inspectable gates.
  useEffect(() => {
    try {
      ensureStandardCellsSeeded();
    } catch {
      /* seed is best-effort; the canvas still works without it */
    }
  }, []);

  // Load the shared component library once for the placement palette.


  useEffect(() => {
    libraryApi
      .list()
      .then(setLibraryComponents)
      .catch(() => {} /* palette section just stays empty */);
  }, [libraryApi]);

  const updateNodeData = useCallback<UpdateNodeData>((nodeId, newData) => {
    setCanvasNodes((nds) =>
      nds.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, ...newData } } : node
      )
    );
  }, [setCanvasNodes]);

  const nodeTypes = useNodeTypes(updateNodeData, libraryApi);

  // Sim clock: ticks only while some board pin blinks (time-dependent
  // behavior); static circuits re-solve on edits alone.
  const needsClock = useMemo(
    () =>
      nodes.some(
        (n) =>
          n.type === 'hardware' &&
          Object.values(n.data.pinConfig ?? {}).some((c) => c.mode === 'blink')
      ),
    [nodes]
  );
  const [simTime, setSimTime] = useState(0);


  useEffect(() => {
    if (!needsClock) return undefined;
    const timer = setInterval(() => setSimTime((Date.now() % 86400000) / 1000), 200);
    return () => clearInterval(timer);
  }, [needsClock]);



  useEffect(() => {
    if (!isSimulating || screenshotCapture) return;
    const simulatedNodes = simulateCircuit(nodes, edges, simTime);

    // Re-render when any simulation output changed (digital value or analog
    // solve results). simulate() is deterministic, so this settles in one pass.
    const hasChanges = simulatedNodes.some((simNode, index) => {
      const original = nodes[index];
      return original && readingsDiffer(original.data, simNode.data);
    });

    if (hasChanges) {
      setCanvasNodes(simulatedNodes);
    }
  }, [nodes, edges, simulateCircuit, setCanvasNodes, simTime, isSimulating]);

  const addNode = useCallback(
    (
      type: string,
      label: string,
      position?: { x: number; y: number },
      extraData?: Record<string, unknown>
    ) => {
      if (refuseCellEdit()) return;
      checkpoint();
      const newNode: DigiNode = {
        id: newId(),
        position: position || { x: 120 + Math.random() * 200, y: 80 + Math.random() * 220 },
        data: { label, value: 0, ...ANALOG_DEFAULT_DATA[type], ...extraData },
        type,
      };
      setNodes((nds) => nds.concat(newNode));
    },
    [setNodes, refuseCellEdit, checkpoint]
  );

  /**
   * Place a shared-library hardware component on the canvas with its pin map.
   * @param component - Library entry to place
   * @param position - Flow position (defaults to a jittered spot)
   */
  const addHardwareNode = useCallback(
    (component: LibraryComponent, position?: { x: number; y: number }) => {
      if (refuseCellEdit()) return;
      checkpoint();
      const nodeId = newId();
      const newNode: DigiNode = {
        id: nodeId,
        position:
          position || { x: 160 + Math.random() * 240, y: 90 + Math.random() * 200 },
        type: 'hardware',
        data: {
          label: component.canonical_name,
          value: 0,
          pins: component.pin_map.pins,
          libraryComponentId: component.id,
          category: component.category,
          imageId: null,
          editablePins: component.source === 'community',
        },
      };
      setNodes((nds) => nds.concat(newNode));
      // Thumbnail: lazily fetch the part's first reference image, if any.
      if ((component.image_count ?? 0) > 0) {
        libraryApi
          .getComponent(component.id)
          .then((detail) => {
            if (detail.images.length > 0) {
              updateNodeData(nodeId, { imageId: detail.images[0].id });
            }
          })
          .catch(() => {});
      }
    },
    [setNodes, libraryApi, updateNodeData, refuseCellEdit, checkpoint]
  );

  /**
   * Stash the dragged palette chip's node type for the canvas drop handler.
   * @param event - HTML5 drag start event
   * @param type - ReactFlow node type
   * @param label - Node label
   */
  const onPaletteDragStart = useCallback(
    (event: React.DragEvent, type: string, label: string, subcircuitRef?: string) => {
      const payload: CanvasDropPayload = { kind: 'palette', type, label, subcircuitRef };
      event.dataTransfer.setData('application/digisim', JSON.stringify(payload));
      event.dataTransfer.effectAllowed = 'move';
    },
    []
  );


  const onCanvasDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  /**
   * Drop a palette chip onto the canvas at the pointer's flow position.
   * @param event - HTML5 drop event
   */
  const onCanvasDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const raw = event.dataTransfer.getData('application/digisim');
      if (!raw || !rfInstance) return;
      const payload = JSON.parse(raw) as CanvasDropPayload;
      const position = rfInstance.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      if (payload.kind === 'library') {
        addHardwareNode(payload.component, position);
      } else {
        addNode(payload.type, payload.label, position, { subcircuitRef: payload.subcircuitRef });
      }
    },
    [rfInstance, addNode, addHardwareNode]
  );

  /** Download the whole canvas as a canonical JSON netlist file. */
  const handleNetlistExport = useCallback(() => {
    const name =
      activeProject?.name.replace(/[^\w\- ]+/g, '').trim() || 'digisim-circuit';
    const doc = exportNetlist(nodes, edges, name);
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${name}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [nodes, edges, activeProject]);

  const canvasRef = useRef(rfInstance);
  canvasRef.current = rfInstance;
  /** The root circuit as last rendered: the only thing ever saved. */
  const circuit = useRef<ProjectState>({ nodes: rootNodes, edges: rootEdges });
  circuit.current = { nodes: rootNodes, edges: rootEdges };

  /** Put a whole document on the canvas. */
  const showCircuit = useCallback(
    (state: ProjectState) => {
      setHierarchyStack([]);
      resetHistory();
      setCanvasNodes(state.nodes);
      setCanvasEdges(state.edges);
      reserveIds(state);
      setTimeout(() => canvasRef.current?.fitView({ padding: 0.15 }), 60);
    },
    [setCanvasNodes, setCanvasEdges, resetHistory]
  );

  /**
   * Save the open project if it differs from what the server has. The browser
   * keeps a copy until the server confirms, so a lost connection, a closed tab or
   * a conflict never costs the work.
   * @param project - Project to save to
   * @param keepalive - Let the request outlive the page
   */
  const saveProject = useCallback(
    async (project: ActiveProject, keepalive = false): Promise<void> => {
      const state = toStoredCircuit(circuit.current.nodes, circuit.current.edges);
      const json = JSON.stringify(state);
      if (json === savedJson.current) return;
      saveUnsaved(project.id, { revision: revision.current, state });
      setSaveStatus('saving');
      const run = saveQueue.current.then(async () => {
        if (json === savedJson.current) return;
        const saved = await projectsApi.update(
          project.id,
          { state, revision: revision.current },
          keepalive
        );
        revision.current = saved.revision;
        savedJson.current = json;
        saveUnsaved(project.id, null);
      });
      saveQueue.current = run.catch(() => {});
      try {
        await run;
        setSaveStatus('saved');
      } catch (error) {
        setSaveStatus('error');
        const status = error instanceof ProjectRequestError ? error.status : 0;
        if (error instanceof ProjectRequestError && error.project) {
          setSaveStatus('conflict');
          setConflict(error.project);
        } else if (status === 401) {
          setNotice('You were signed out. Sign in again to save. Your changes are kept in this browser.');
          openSignIn();
        } else if (status >= 400 && status < 500 && status !== 429) {
          setNotice(`${(error as Error).message}. Your changes are kept in this browser.`);
        } else {
          setTimeout(() => setSaveAttempt((attempt) => attempt + 1), RETRY_MS);
        }
        throw error;
      }
    },
    [projectsApi, openSignIn]
  );

  /** Save now instead of waiting for the canvas to go quiet. */
  const flushPendingSave = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    waitingSince.current = null;
    if (!activeProject) {
      saveDraft(toStoredCircuit(circuit.current.nodes, circuit.current.edges));
    } else if (!conflict) {
      await saveProject(activeProject).catch(() => {} /* the browser copy stays */);
    }
  }, [activeProject, conflict, saveProject]);

  /** Make a project the open one, with the canvas already showing it. */
  const activateProject = useCallback(
    (project: ProjectFolder) => {
      revision.current = project.revision;
      setActiveProject({ id: project.id, name: project.name });
      setConflict(null);
      setSaveStatus('saved');
      if (user?.id) saveLastProject({ userId: user.id, projectId: project.id });
    },
    [user]
  );

  /**
   * Open a project folder: save the current work, then restore the project's
   * circuit. Changes this browser never got confirmed are brought back too.
   * @param folder - Folder chosen in the projects modal
   * @param dropLocalChanges - Take the server's version as it is
   */
  const openProject = useCallback(
    async (folder: Pick<ProjectFolder, 'id'>, dropLocalChanges = false) => {
      setProjectsOpen(false);
      if (!dropLocalChanges) await flushPendingSave();
      setOpeningProject(true);
      try {
        const project = await projectsApi.get(folder.id);
        const json = JSON.stringify(project.state);
        const local = dropLocalChanges ? null : readUnsaved(project.id);
        savedJson.current = json;
        if (!local || JSON.stringify(local.state) === json) {
          saveUnsaved(project.id, null);
          showCircuit(project.state);
          activateProject(project);
        } else {
          showCircuit(local.state);
          activateProject(project);
          if (local.revision !== project.revision) {
            setConflict(project);
            setSaveStatus('conflict');
          }
        }
      } catch (error) {
        if (error instanceof ProjectRequestError && error.status === 404) saveLastProject(null);
        const message = error instanceof Error ? error.message : String(error);
        setNotice(`Could not open the project: ${message}`);
      } finally {
        setOpeningProject(false);
      }
    },
    [flushPendingSave, projectsApi, showCircuit, activateProject]
  );

  /**
   * Create a project and open it.
   * @param name - Folder name
   * @param description - Folder description
   * @param keepCanvas - Put what is on the canvas into it, instead of starting empty
   */
  const createProject = useCallback(
    async (name: string, description: string, keepCanvas: boolean) => {
      await flushPendingSave();
      const state = keepCanvas
        ? toStoredCircuit(circuit.current.nodes, circuit.current.edges)
        : { nodes: [], edges: [] };
      const project = await projectsApi.create(name, description, state);
      // The unsaved canvas now has a home, so it is no longer a loose draft.
      if (keepCanvas && !activeProject) saveDraft(null);
      savedJson.current = JSON.stringify(state);
      if (!keepCanvas) showCircuit(state);
      activateProject(project);
      setProjectsOpen(false);
    },
    [flushPendingSave, projectsApi, activeProject, showCircuit, activateProject]
  );

  /** Go back to the loose canvas kept in this browser. */
  const showDraft = useCallback(() => {
    setActiveProject(null);
    setInventoryOpen(false);
    setConflict(null);
    setSaveStatus('idle');
    saveLastProject(null);
    showCircuit(readDraft() ?? { nodes: initialNodes, edges: initialEdges });
  }, [showCircuit]);

  /** Close the open project once it is saved. */
  const closeProject = useCallback(async () => {
    await flushPendingSave();
    showDraft();
  }, [flushPendingSave, showDraft]);

  /** Save, sign out, and take the account's work off the screen. */
  const signOut = useCallback(async () => {
    await flushPendingSave();
    try {
      await logout();
      if (activeProject) showDraft();
    } catch {
      setNotice('Could not sign out. Check your connection and try again.');
    }
  }, [flushPendingSave, logout, activeProject, showDraft]);

  /** Settle a conflict by keeping this browser's version as a new project. */
  const keepAsCopy = useCallback(async () => {
    if (!activeProject) return;
    const state = toStoredCircuit(circuit.current.nodes, circuit.current.edges);
    try {
      const copy = await projectsApi.create(`${activeProject.name.slice(0, 112)} (copy)`, '', state);
      saveUnsaved(activeProject.id, null);
      savedJson.current = JSON.stringify(state);
      activateProject(copy);
    } catch (error) {
      setNotice(`Could not save a copy: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [activeProject, projectsApi, activateProject]);

  // Debounced autosave of the root circuit while a project is open. Opening a cell
  // only changes the view, never the root, so it saves nothing. Runs again after a
  // failed save and after signing back in.
  useEffect(() => {
    if (!activeProject || !user || conflict) return undefined;
    waitingSince.current ??= Date.now();
    const waited = Date.now() - waitingSince.current;
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      waitingSince.current = null;
      saveProject(activeProject).catch(() => {} /* shown by saveProject */);
    }, Math.max(0, Math.min(AUTOSAVE_MS, AUTOSAVE_MAX_WAIT_MS - waited)));
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [rootNodes, rootEdges, activeProject, user, conflict, saveAttempt, saveProject]);

  // Without a project, the canvas is kept in this browser. A steady timer, because
  // a running simulation changes the canvas too often to wait for quiet.
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const looseCanvas = !activeProject && !openingProject;
  const looseCanvasRef = useRef(looseCanvas);
  looseCanvasRef.current = looseCanvas;
  useEffect(() => {
    if (!looseCanvas || draftTimer.current) return;
    draftTimer.current = setTimeout(() => {
      draftTimer.current = null;
      if (looseCanvasRef.current) {
        saveDraft(toStoredCircuit(circuit.current.nodes, circuit.current.edges));
      }
    }, DRAFT_MS);
  }, [rootNodes, rootEdges, looseCanvas]);

  // Last chance to save when the tab closes, reloads or goes to the background.
  useEffect(() => {
    const onHide = (): void => {
      if (!activeProject) {
        if (looseCanvasRef.current) {
          saveDraft(toStoredCircuit(circuit.current.nodes, circuit.current.edges));
        }
      } else if (!conflict) {
        saveProject(activeProject, true).catch(() => {} /* the browser copy stays */);
      }
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') onHide();
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [activeProject, conflict, saveProject]);

  // A page that loads already signed in returns to the project that was open.
  // Signing in later leaves the canvas alone, so a guest keeps what they built,
  // except that another account's project is put away.
  const lastUser = useRef<number | 'guest' | null>(null);
  useEffect(() => {
    const previous = lastUser.current;
    if (isGuest && previous === null) lastUser.current = 'guest';
    if (!user?.id || previous === user.id) return;
    lastUser.current = user.id;
    if (previous === null) {
      const last = readLastProject();
      if (last?.userId === user.id) openProject({ id: last.projectId });
    } else if (activeProject && previous !== 'guest') {
      showDraft();
    }
  }, [user, isGuest, activeProject, openProject, showDraft]);

  /**
   * Place a parsed netlist onto the canvas (appended, never replacing) by
   * remapping its local keys to fresh node ids.
   * @param payload - Validated netlist blueprints from the import dialog
   */
  const importNetlist = useCallback(
    (payload: NetlistImportPayload) => {
      setNetlistImportOpen(false);
      const idByKey = new Map<string, string>();
      const newNodes: DigiNode[] = payload.nodes.map((blueprint) => {
        const nodeId = newId();
        idByKey.set(blueprint.key, nodeId);
        return {
          id: nodeId,
          position: { x: blueprint.x, y: blueprint.y },
          data: { label: blueprint.label, value: 0 },
          type: blueprint.type,
        };
      });
      const newEdges: DigiEdge[] = payload.edges.map((e) => ({
        id: `e${idByKey.get(e.sourceKey)}-${idByKey.get(e.targetKey)}-${e.targetHandle || 'in'}`,
        source: idByKey.get(e.sourceKey) as string,
        target: idByKey.get(e.targetKey) as string,
        sourceHandle: null,
        targetHandle: e.targetHandle,
      }));
      const { nodes: oldNodes, edges: oldEdges } = canvasCircuit.current;
      editCircuit({ nodes: oldNodes.concat(newNodes), edges: oldEdges.concat(newEdges) });
      setTimeout(() => rfInstance?.fitView({ padding: 0.15 }), 60);
    },
    [editCircuit, rfInstance]
  );

  const selectedNodes = useMemo(() => nodes.filter((n) => n.selected), [nodes]);

  const selectedEdges = useMemo(() => edges.filter((e) => e.selected), [edges]);

  /** Delete the selected parts and wires. */
  const deleteSelection = useCallback(() => {
    if (selectedNodes.length + selectedEdges.length === 0) return;
    const ids = (items: { id: string }[]): Set<string> => new Set(items.map(({ id }) => id));
    editCircuit(remove(canvasCircuit.current, ids(selectedNodes), ids(selectedEdges)));
  }, [selectedNodes, selectedEdges, editCircuit]);

  /** Copy the selected parts, and the wires between them, down and to the right. */
  const duplicateSelection = useCallback(() => {
    if (selectedNodes.length === 0) return;
    const ids = new Set(selectedNodes.map(({ id }) => id));
    editCircuit(duplicate(canvasCircuit.current, ids, { x: 48, y: 48 }, newId));
  }, [selectedNodes, editCircuit]);

  const canvasElement = useRef<HTMLDivElement | null>(null);
  const { guide, onPointerDown, connection } = useWiring({
    canvas: canvasElement,
    flow: rfInstance,
    circuit: canvasCircuit,
    enabled: !inCell,
    onEdit: editCircuit,
  });

  /** Moving parts is one undo step, and picking one up without moving it is none. */
  const beforeDrag = useRef<ProjectState | null>(null);
  const onDragStart = useCallback(() => {
    beforeDrag.current = canvasCircuit.current;
  }, []);
  const onDragStop = useCallback(() => {
    const before = beforeDrag.current;
    beforeDrag.current = null;
    if (!before) return;
    const positions = new Map(before.nodes.map(({ id, position }) => [id, position]));
    const hasMoved = canvasCircuit.current.nodes.some(({ id, position }) => {
      const old = positions.get(id);
      return old !== undefined && (old.x !== position.x || old.y !== position.y);
    });
    if (hasMoved) checkpoint(before);
  }, [checkpoint]);

  // Global Keyboard Shortcuts (Cmd+K, Cmd+J, Cmd+Z, Cmd+Shift+Z, Cmd+D, Delete, Space, ?, W, P, Esc)
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      // Cmd+K / Ctrl+K: Command Palette
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandPaletteOpen((open) => !open);
        return;
      }

      // Ctrl/Cmd+J toggles the bottom terminal (like a code editor).
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        setTerminalOpen((open) => !open);
        return;
      }

      // Typing in a field keeps its own undo, delete and letters.
      if (isInput) return;

      if (event.ctrlKey || event.metaKey) {
        const key = event.key.toLowerCase();
        const action =
          key === 'z' ? (event.shiftKey ? redo : undo) : key === 'y' ? redo : key === 'd' ? duplicateSelection : null;
        if (action) {
          event.preventDefault();
          action();
        }
        return;
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        deleteSelection();
        return;
      }

      if (event.key === '?' || (event.shiftKey && event.key === '/')) {
        event.preventDefault();
        setHotkeyCheatsheetOpen((open) => !open);
      } else if (event.key === 'Escape') {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
        } else if (hotkeyCheatsheetOpen) {
          setHotkeyCheatsheetOpen(false);
        } else if (hierarchyStack.length > 0) {
          handlePopHierarchy();
        }
      } else if (event.code === 'Space') {
        event.preventDefault();
        setIsSimulating((sim) => !sim);
      } else if (event.key.toLowerCase() === 'w') {
        event.preventDefault();
        setWireMode((wm) => !wm);
      } else if (event.key.toLowerCase() === 'p') {
        event.preventDefault();
        setProbeMode((pm) => !pm);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    commandPaletteOpen,
    hotkeyCheatsheetOpen,
    hierarchyStack.length,
    handlePopHierarchy,
    undo,
    redo,
    duplicateSelection,
    deleteSelection,
  ]);

  /** Keep the hover-peeked toolbox open (cancel any scheduled close). */
  const holdSidebarPeek = useCallback(() => {
    if (sidebarPeekTimer.current) clearTimeout(sidebarPeekTimer.current);
    setSidebarPeek(true);
  }, []);

  /** Schedule the hover-peeked toolbox to close shortly after mouse-out. */
  const releaseSidebarPeek = useCallback(() => {
    if (sidebarPeekTimer.current) clearTimeout(sidebarPeekTimer.current);
    sidebarPeekTimer.current = setTimeout(() => setSidebarPeek(false), 260);
  }, []);

  /**
   * Drag the toolbox's right edge to resize it.
   * @param event - Mouse-down on the resize handle
   */
  const startSidebarResize = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = sidebarWidth;
      // One width update per animation frame — per-mousemove updates make
      // ReactFlow's ResizeObserver loop and trip the CRA dev-error overlay.
      let frame = 0;
      const onMove = (move: MouseEvent): void => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          setSidebarWidth(
            Math.min(430, Math.max(200, startWidth + (move.clientX - startX)))
          );
        });
      };
      const onUp = (): void => {
        if (frame) cancelAnimationFrame(frame);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [sidebarWidth]
  );

  // Long-press on the canvas (touch only) toggles drag-to-select mode.
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Arm the long-press timer that enables touch selection mode.
   * @param event - Touch start on the canvas wrapper
   */
  const onWrapperTouchStart = useCallback((event: React.TouchEvent) => {
    if (event.touches.length !== 1) return;
    longPressTimer.current = setTimeout(() => {
      setTouchSelectMode(true);
      if (navigator.vibrate) navigator.vibrate(30);
    }, 550);
  }, []);

  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  }, []);

  const clearCanvas = useCallback(() => {
    if (!confirmReplaceRoot('Clearing the canvas')) return;
    checkpoint({ nodes: rootNodes, edges: rootEdges });
    setCanvasNodes([]);
    setCanvasEdges([]);
  }, [setCanvasNodes, setCanvasEdges, confirmReplaceRoot, checkpoint, rootNodes, rootEdges]);

  const liveEdges = useMemo(() => drawnWires(nodes, edges, guide?.edgeId), [nodes, edges, guide?.edgeId]);

  // In the Export dropdown, and in the File menu where the header has no room for it.
  const exportItems = (
    <>
      <button
        type="button"
        className="nav-dropdown-item"
        onClick={handleNetlistExport}
      >
        <span>📄 Export JSON Netlist</span>
      </button>
      <button
        type="button"
        className="nav-dropdown-item"
        onClick={handleSpiceExport}
      >
        <span>⚡ Export SPICE (.cir)</span>
      </button>
      <button
        type="button"
        className="nav-dropdown-item"
        onClick={handleSpectreExport}
      >
        <span>🏛 Export Cadence Spectre</span>
      </button>
      <div className="nav-dropdown-sep" />
      <button
        type="button"
        className="nav-dropdown-item"
        onClick={handleGerberExport}
      >
        <span>🖨 Export Gerber RS-274X</span>
      </button>
    </>
  );

  return (
    <div className="app-container">
      <header className="navbar">
        {/* Left Section: Brand & Toolbar Menus */}
        <div className="navbar-left">
          <div className="navbar-brand" title="DigiSim Virtuoso EDA Workstation">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <path d="M9 3v18M15 3v18" />
            </svg>
            <span>DigiSim</span>
            <span className="brand-tag">v2.0 Pro</span>
          </div>

          <div className="nav-divider" />

          {/* Professional Menu Toolbar Dropdowns */}
          <nav className="nav-menu-bar" onClick={(e) => e.stopPropagation()}>
            {/* File Menu */}
            <div className="nav-menu-item">
              <button
                type="button"
                className={`nav-menu-btn ${activeMenu === 'file' ? 'nav-menu-btn--active' : ''}`}
                onClick={() => setActiveMenu((m) => (m === 'file' ? null : 'file'))}
              >
                File <span className="nav-menu-arrow">▾</span>
              </button>
              {activeMenu === 'file' && (
                <div className="nav-dropdown">
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setNetlistImportOpen(true);
                      setActiveMenu(null);
                    }}
                  >
                    <span>📥 Import Netlist</span>
                  </button>
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setProjectsOpen(true);
                      setActiveMenu(null);
                    }}
                  >
                    <span>📁 Projects Manager</span>
                  </button>
                  {activeProject && (
                    <button
                      type="button"
                      className="nav-dropdown-item"
                      onClick={() => {
                        setInventoryOpen(true);
                        setActiveMenu(null);
                      }}
                    >
                      <span>🧾 Project Inventory</span>
                    </button>
                  )}
                  <div className="nav-dropdown-narrow" onClick={() => setActiveMenu(null)}>
                    <div className="nav-dropdown-sep" />
                    {exportItems}
                  </div>
                  <div className="nav-dropdown-sep" />
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      clearCanvas();
                      setActiveMenu(null);
                    }}
                  >
                    <span>🗑 Clear Canvas</span>
                  </button>
                </div>
              )}
            </div>

            {/* Simulate Menu */}
            <div className="nav-menu-item">
              <button
                type="button"
                className={`nav-menu-btn ${activeMenu === 'simulate' ? 'nav-menu-btn--active' : ''}`}
                onClick={() => setActiveMenu((m) => (m === 'simulate' ? null : 'simulate'))}
              >
                Simulate <span className="nav-menu-arrow">▾</span>
              </button>
              {activeMenu === 'simulate' && (
                <div className="nav-dropdown">
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setIsSimulating((s) => !s);
                      setActiveMenu(null);
                    }}
                  >
                    <span>{isSimulating ? '⏸ Pause Simulation' : '▶ Run Simulation'}</span>
                    <span className="nav-dropdown-kbd">Space</span>
                  </button>
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setIsSimulating(false);
                      setActiveMenu(null);
                    }}
                  >
                    <span>⏭ Single Step</span>
                  </button>
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setIsSimulating(false);
                      setActiveMenu(null);
                    }}
                  >
                    <span>↺ Reset Simulation</span>
                  </button>
                </div>
              )}
            </div>

            {/* Tools Menu */}
            <div className="nav-menu-item">
              <button
                type="button"
                className={`nav-menu-btn ${activeMenu === 'tools' ? 'nav-menu-btn--active' : ''}`}
                onClick={() => setActiveMenu((m) => (m === 'tools' ? null : 'tools'))}
              >
                Tools <span className="nav-menu-arrow">▾</span>
              </button>
              {activeMenu === 'tools' && (
                <div className="nav-dropdown">
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setCommandPaletteOpen(true);
                      setActiveMenu(null);
                    }}
                  >
                    <span>⌘ Command Palette</span>
                    <span className="nav-dropdown-kbd">⌘K</span>
                  </button>
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setCopilotOpen((o) => !o);
                      setActiveMenu(null);
                    }}
                  >
                    <span>🤖 DigiCopilot AI</span>
                  </button>
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setPcb3dOpen((o) => !o);
                      setActiveMenu(null);
                    }}
                  >
                    <span>🧊 3D PCB View</span>
                  </button>
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setTerminalOpen((o) => !o);
                      setActiveMenu(null);
                    }}
                  >
                    <span>⌘ Interactive Terminal</span>
                    <span className="nav-dropdown-kbd">Ctrl+J</span>
                  </button>
                </div>
              )}
            </div>

            {/* Help Menu */}
            <div className="nav-menu-item">
              <button
                type="button"
                className={`nav-menu-btn ${activeMenu === 'help' ? 'nav-menu-btn--active' : ''}`}
                onClick={() => setActiveMenu((m) => (m === 'help' ? null : 'help'))}
              >
                Help <span className="nav-menu-arrow">▾</span>
              </button>
              {activeMenu === 'help' && (
                <div className="nav-dropdown">
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setGalleryOpen(true);
                      setActiveMenu(null);
                    }}
                  >
                    <span>🚀 Examples Showcase</span>
                  </button>
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setTourOpen(true);
                      setActiveMenu(null);
                    }}
                  >
                    <span>💡 60-Sec Interactive Guide</span>
                  </button>
                  <button
                    type="button"
                    className="nav-dropdown-item"
                    onClick={() => {
                      setHotkeyCheatsheetOpen(true);
                      setActiveMenu(null);
                    }}
                  >
                    <span>⌨ Keyboard Shortcuts</span>
                    <span className="nav-dropdown-kbd">?</span>
                  </button>
                </div>
              )}
            </div>
          </nav>
        </div>

        {/* Center Section: Transport Controls & Status */}
        <div className="navbar-center">
          <div className="nav-transport-pill">
            <button
              type="button"
              className={`nav-transport-btn ${isSimulating ? 'nav-transport-btn--run' : 'nav-transport-btn--paused'}`}
              onClick={() => setIsSimulating((sim) => !sim)}
              title="Run / Pause Simulation (Space)"
            >
              {isSimulating ? (
                <>
                  <span className="pulse-dot" />
                  <span>Running</span>
                </>
              ) : (
                <>
                  <span>▶</span>
                  <span>Run</span>
                </>
              )}
            </button>
            <button
              type="button"
              className="nav-transport-btn"
              onClick={() => setIsSimulating(false)}
              title="Single Time Step"
            >
              ⏭
            </button>
            <button
              type="button"
              className="nav-transport-btn"
              onClick={() => {
                setIsSimulating(false);
              }}
              title="Reset Simulation (↺)"
            >
              ↺
            </button>
          </div>

          <div className="stat-chip" title="Canvas Elements Count">
            <span>{nodes.length} Nodes</span>
          </div>

          {activeProject && (
            <span className="stat-chip project-chip" title="Active Project">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" /></svg>
              <span className="project-chip__name" title={activeProject.name}>{activeProject.name}</span>
              {saveStatus !== 'idle' && (
                <span className="save-status" title="Project save status">
                  {describeSaveStatus(saveStatus)}
                </span>
              )}
              <button
                className="logout-btn"
                onClick={closeProject}
                title="Close Project"
              >
                ✕
              </button>
            </span>
          )}
        </div>

        {/* Right Section: Quick Triggers, Export Dropdown, and User Profile */}
        <div className="navbar-right">
          <button
            type="button"
            className="nav-tool-btn nav-tool-btn--showcase"
            onClick={() => setGalleryOpen(true)}
            title="Explore 1-click playable example circuits"
          >
            🚀 Examples
          </button>

          <button
            type="button"
            className={`nav-tool-btn nav-tool-btn--copilot ${copilotOpen ? 'nav-tool-btn--active' : ''}`}
            onClick={() => setCopilotOpen((o) => !o)}
            title="DigiCopilot AI EDA Assistant"
          >
            🤖 DigiCopilot
          </button>

          <button
            type="button"
            className={`nav-tool-btn nav-tool-btn--optional ${pcb3dOpen ? 'nav-tool-btn--active' : ''}`}
            onClick={() => setPcb3dOpen((o) => !o)}
            title="Interactive 3D PCB View"
          >
            🧊 3D PCB
          </button>

          <button
            type="button"
            className="nav-tool-btn nav-tool-btn--optional"
            onClick={() => setCommandPaletteOpen(true)}
            title="Command Palette (⌘K / Ctrl+K)"
          >
            ⌘K
          </button>

          <div className="nav-divider" />

          {/* Export Dropdown on Side */}
          <div className="nav-export-wrap" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="nav-export-btn"
              onClick={() => setExportDropdownOpen((o) => !o)}
              title="Export Circuit Netlists and Manufacturing Files"
            >
              <span>Export</span>
              <span className="nav-menu-arrow">▾</span>
            </button>
            {exportDropdownOpen && (
              <div className="nav-dropdown" style={{ right: 0, left: 'auto' }}>
                {exportItems}
              </div>
            )}
          </div>

          <div className="nav-divider" />

          {/* User Auth Section */}
          <div className="nav-user-section">
            {user ? (
              <div className="user-chip-logged">
                <span className="user-chip__email" title={user.email ?? undefined}>👤 {user.email}</span>
                <button className="btn-logout-link" onClick={signOut} title="Sign out">
                  Sign out
                </button>
              </div>
            ) : isGuest ? (
              <div className="user-chip-guest">
                <span>👤 Guest</span>
                <button className="btn-login-accent" onClick={openSignIn} title="Sign in or create an account">
                  Sign in
                </button>
              </div>
            ) : null}
          </div>

        </div>
      </header>
      {inventoryOpen && activeProject && (
        <InventoryModal
          folderId={activeProject.id}
          projectName={activeProject.name}
          onClose={() => setInventoryOpen(false)}
        />
      )}
      {projectsOpen && (
        <ProjectsModal
          activeProjectId={activeProject?.id ?? null}
          onOpenProject={openProject}
          onCreateProject={createProject}
          onProjectRenamed={({ id: renamedId, name }) =>
            setActiveProject((open) => (open?.id === renamedId ? { ...open, name } : open))
          }
          onProjectDeleted={(deletedId) => {
            saveUnsaved(deletedId, null);
            if (activeProject?.id === deletedId) showDraft();
          }}
          onClose={() => setProjectsOpen(false)}
        />
      )}
      {netlistImportOpen && (
        <NetlistImportDialog
          onImport={importNetlist}
          onCancel={() => setNetlistImportOpen(false)}
        />
      )}
      {packageNodes && (
        <PackageSubcircuitModal
          nodes={packageNodes}
          edges={edges}
          onClose={() => setPackageNodes(null)}
          onSave={(def) => {
            handleSaveCustomComponent(def);
            setPackageNodes(null);
          }}
        />
      )}
      {galleryOpen && (
        <CircuitGalleryModal
          open={galleryOpen}
          onClose={() => setGalleryOpen(false)}
          onLoadCircuit={handleLoadSampleCircuit}
        />
      )}
      {tourOpen && (
        <InteractiveTourModal
          open={tourOpen}
          onClose={() => setTourOpen(false)}
          onOpenGallery={() => {
            setTourOpen(false);
            setGalleryOpen(true);
          }}
        />
      )}
      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onAddComponent={(type, label, extra) => addNode(type, label, undefined, extra)}
        onAddHardwareNode={addHardwareNode}
        onSwitchPDK={handleSwitchPDK}
        onRunSimulation={() => setIsSimulating(true)}
        onStepSimulation={() => {
          setIsSimulating(false);
          setSimTime((t) => t + 0.1);
        }}
        onResetSimulation={() => {
          // Clearing simulation outputs is not an edit, so it works inside cells too.
          setCanvasNodes((nds) =>
            nds.map((n) => ({
              ...n,
              data: {
                ...n.data,
                value: 0,
                current: 0,
                voltageDrop: 0,
                brightness: 0,
              },
            }))
          );
        }}
        onOpenPcb3D={() => setPcb3dOpen(true)}
        onOpenCopilot={() => setCopilotOpen(true)}
        onExportSpice={handleSpiceExport}
        onExportGerber={handleGerberExport}
        onExportJson={handleNetlistExport}
        onToggleTerminal={() => setTerminalOpen((open) => !open)}
        onToggleWireMode={() => setWireMode((wm) => !wm)}
        onToggleProbeMode={() => setProbeMode((pm) => !pm)}
        onDrillDown={() => {
          const subckt = nodes.find((n) => n.selected && n.type === 'subckt');
          if (subckt) {
            handleDrillDown(subckt.data.cellName || 'INVERTER', subckt.data.params || {});
          }
        }}
        onPopHierarchy={handlePopHierarchy}
        onFitView={() => rfInstance?.fitView({ padding: 0.15 })}
        onClearCanvas={clearCanvas}
        onOpenHotkeyCheatsheet={() => setHotkeyCheatsheetOpen(true)}
        libraryComponents={libraryComponents}
        activeTechNode={activeTechNode}
      />
      <HotkeyCheatsheetModal
        open={hotkeyCheatsheetOpen}
        onClose={() => setHotkeyCheatsheetOpen(false)}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onToggleSimulation={() => setIsSimulating((sim) => !sim)}
        onToggleWireMode={() => setWireMode((wm) => !wm)}
        onToggleProbeMode={() => setProbeMode((pm) => !pm)}
        onUndo={undo}
        onPopHierarchy={handlePopHierarchy}
        onToggleTerminal={() => setTerminalOpen((open) => !open)}
      />
      <HotkeyFloatingTrigger onClick={() => setHotkeyCheatsheetOpen(true)} />
      <div className="content-wrapper">
        <Sidebar
          sidebarOpen={sidebarOpen}
          sidebarPinned={sidebarPinned}
          sidebarPeek={sidebarPeek}
          sidebarWidth={sidebarWidth}
          sidebarView={sidebarView}
          setSidebarView={setSidebarView}
          setSidebarPinned={setSidebarPinned}
          setSidebarPeek={setSidebarPeek}
          setSidebarOpen={setSidebarOpen}
          isTouch={isTouch}
          holdSidebarPeek={holdSidebarPeek}
          releaseSidebarPeek={releaseSidebarPeek}
          onPaletteDragStart={onPaletteDragStart}
          addNode={addNode}
          analogPalette={ANALOG_PALETTE}
          gatePalette={GATE_PALETTE}
          clearCanvas={clearCanvas}
          startSidebarResize={startSidebarResize}
        />
        <div className="canvas-column">
          {conflict && (
            <div className="conflict-bar" role="alert">
              <p>
                <strong>This project was changed somewhere else.</strong> What you see here is
                your version. It is not saved yet.
              </p>
              <div className="conflict-bar__actions">
                <button className="conflict-bar__primary" onClick={keepAsCopy}>
                  Keep mine as a copy
                </button>
                <button onClick={() => openProject(conflict, true)}>Use the other version</button>
              </div>
            </div>
          )}
          {hierarchyStack.length > 0 && (
            <div
              className="hierarchy-breadcrumb-bar"
              style={{
                padding: '6px 16px',
                background: 'rgba(15, 23, 42, 0.96)',
                borderBottom: '1px solid rgba(129, 140, 248, 0.3)',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                zIndex: 20,
                fontSize: '0.8rem',
                color: '#c7d2fe',
              }}
            >
              <button
                onClick={handlePopHierarchy}
                className="btn"
                style={{
                  padding: '3px 10px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  background: 'linear-gradient(135deg, #4f46e5, #6366f1)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '4px',
                  cursor: 'pointer',
                }}
              >
                ← Pop to Parent
              </button>
              <span style={{ color: '#94a3b8' }}>Hierarchy: Root</span>
              {hierarchyStack.map((item, idx) => (
                <React.Fragment key={idx}>
                  <span style={{ color: '#64748b' }}>&gt;</span>
                  <span style={{ fontWeight: 600, color: '#38bdf8' }}>{item.label}</span>
                </React.Fragment>
              ))}
              <span
                role="note"
                title={CELL_READ_ONLY_MESSAGE}
                style={{ marginLeft: 'auto', color: '#fbbf24', fontWeight: 600 }}
              >
                🔒 Read-only cell view · edits are not saved, simulation controls stay live
              </span>
            </div>
          )}
          <CircuitHealthBar
            nodes={nodes}
            edges={edges}
            paused={!isSimulating}
            onAutoFix={(fixedNodes, fixedEdges) => {
              setNodes(fixedNodes);
              setEdges(fixedEdges);
            }}
          />
        <div
          ref={canvasElement}
          className="reactflow-wrapper"
          onPointerDown={onPointerDown}
          onDrop={onCanvasDrop}
          onDragOver={onCanvasDragOver}
          onTouchStart={isTouch ? onWrapperTouchStart : undefined}
          onTouchMove={isTouch ? cancelLongPress : undefined}
          onTouchEnd={isTouch ? cancelLongPress : undefined}
          style={{ position: 'relative' }}
        >
          <FalstadFlowOverlay nodes={nodes} edges={edges} />
          <InteractiveProbeTooltip nodes={nodes} edges={edges} visible={!guide} />
          <DigiCopilotPanel
            open={copilotOpen}
            onClose={() => setCopilotOpen(false)}
            nodes={nodes}
            onApplySchematic={(newNodes, newEdges) => {
              if (!confirmReplaceRoot('Applying the DigiCopilot schematic')) return false;
              setCanvasNodes(newNodes);
              setCanvasEdges(newEdges);
              return true;
            }}
            onArrangeNodes={(arrangedNodes) => {
              if (refuseCellEdit()) return false;
              checkpoint();
              setCanvasNodes(settleJunctions(arrangedNodes, edges));
              return true;
            }}
          />
          <Pcb3DViewer
            open={pcb3dOpen}
            onClose={() => setPcb3dOpen(false)}
            nodes={nodes}
            edges={edges}
          />
          {isTouch && touchSelectMode && (
            <button
              className="select-mode-chip"
              onClick={() => setTouchSelectMode(false)}
            >
              ▣ Selection mode — tap to exit
            </button>
          )}
          {wireMode && (
            <button
              className="select-mode-chip"
              onClick={() => setWireMode(false)}
            >
              ✎ Wire mode — tap to exit
            </button>
          )}
          {probeMode && (
            <button
              className="select-mode-chip"
              onClick={() => setProbeMode(false)}
            >
              🔍 Probe mode — tap to exit
            </button>
          )}
          {!inCell && (
            <SelectionToolbar
              anchorNodes={
                selectedNodes.length > 0
                  ? selectedNodes
                  : nodes.filter(({ id }) => selectedEdges.some(({ source, target }) => source === id || target === id))
              }
              viewport={viewport}
              onDelete={deleteSelection}
              {...(selectedNodes.length > 0 && {
                onDuplicate: duplicateSelection,
                onPackage: () => setPackageNodes(selectedNodes),
              })}
            />
          )}
          {selectedNodes.length === 1 && !isJunction(selectedNodes[0]) && !inCell && (
            <InspectorPanel
              node={selectedNodes[0]}
              updateNodeData={updateNodeData}
              onDelete={deleteSelection}
            />
          )}
          {openingProject && (
            <div className="detect-overlay" role="status">
              <span className="spinner" /> Opening your project…
            </div>
          )}
          {notice && (
            <div className="detect-error" role="alert">
              {notice}
              <button className="detect-error-dismiss" aria-label="Dismiss" onClick={() => setNotice(null)}>
                ✕
              </button>
            </div>
          )}

          {hierarchyStack.length > 0 && (
            <div className="hierarchy-breadcrumbs">
              <span className="breadcrumb" onClick={() => {
                exitToRoot();
              }}>Top Level Canvas</span>
              {hierarchyStack.map((level, i) => (
                <React.Fragment key={level.cellName + i}>
                  <span className="breadcrumb-separator"> {">"} </span>
                  <span className="breadcrumb" onClick={() => {
                    if (i === hierarchyStack.length - 1) return;
                    const target = hierarchyStack[i + 1];
                    setCanvasNodes(target.nodes);
                    setCanvasEdges(target.edges);
                    setHierarchyStack(hierarchyStack.slice(0, i + 1));
                  }}>{level.label}</span>
                </React.Fragment>
              ))}
            </div>
          )}

          <ReactFlow
            nodes={nodes}
            edges={liveEdges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            {...connection}
            onNodeDragStart={onDragStart}
            onNodeDragStop={onDragStop}
            onSelectionDragStart={onDragStart}
            onSelectionDragStop={onDragStop}
            nodeDragThreshold={3}
            onInit={setRfInstance}
            onMove={(_, vp) => setViewport(vp)}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodeDoubleClick={(_, node) => {
              if (isJunction(node)) return;
              if (refuseCellEdit()) return;
              setSelectedPropNode(node as DigiNode);
              setPropModalOpen(true);
            }}
            // Loose mode lets wires land on the stacked target+source handle
            // pairs used by analog terminals and hardware pins (bidirectional).
            connectionMode={ConnectionMode.Loose}
            fitView={!screenshotCapture}
            minZoom={0.02}
            maxZoom={10.0}
            panOnScroll={!isTouch}
            zoomOnPinch
            // Desktop: left-drag draws a selection box, middle/right-drag pans.
            // Touch: single-finger pan stays off (conflicts with node drag);
            // two-finger pinch pans/zooms, long-press enables drag-select.
            selectionOnDrag={isTouch ? touchSelectMode : true}
            panOnDrag={isTouch ? !touchSelectMode : [1, 2]}
            selectionMode={SelectionMode.Partial}
            multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
            deleteKeyCode={null} // The shortcuts delete, so that wires heal and undo works.
            nodesDraggable={!inCell}
            // Cell nodes are not draggable, so they lose ReactFlow's "nopan"
            // class and a double-click would zoom instead of reaching the
            // properties editor's read-only refusal.
            zoomOnDoubleClick={!inCell}
            nodesConnectable={!inCell}
            proOptions={{ hideAttribution: true }}
          >
            <MiniMap
              pannable
              zoomable
              nodeColor={(n) => (n.data?.value === 1 ? '#4ade80' : '#334155')}
              maskColor="rgba(8, 12, 22, 0.72)"
            />
            <Controls>
              <ControlButton onClick={undo} disabled={!canUndo} title="Undo" aria-label="Undo">
                <svg viewBox="0 0 24 24"><path d="M12 5a7 7 0 1 1-6.3 10l1.8-.9A5 5 0 1 0 12 7H8v3L3 6l5-4v3z" /></svg>
              </ControlButton>
              <ControlButton onClick={redo} disabled={!canRedo} title="Redo" aria-label="Redo">
                <svg viewBox="0 0 24 24"><path d="M12 5a7 7 0 1 0 6.3 10l-1.8-.9A5 5 0 1 1 12 7h4v3l5-4-5-4v3z" /></svg>
              </ControlButton>
            </Controls>
            <WireGuide guide={guide} />
            <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} color="rgba(255, 255, 255, 0.2)" />
          </ReactFlow>
        </div>
        <ComponentPropertiesModal
          open={propModalOpen}
          node={selectedPropNode}
          onClose={() => setPropModalOpen(false)}
          onUpdateNodeData={(nodeId, updatedData) => {
            updateNodeData(nodeId, updatedData);
            setSelectedPropNode((prev) =>
              prev && prev.id === nodeId
                ? { ...prev, data: { ...prev.data, ...updatedData } }
                : prev
            );
          }}
        />
          <TerminalPanel
            nodes={nodes}
            edges={edges}
            open={terminalOpen}
            onClose={() => setTerminalOpen(false)}
          />
        </div>
        <NetlistPanel
          nodes={nodes}
          edges={edges}
          open={netlistOpen}
          onToggle={() => setNetlistOpen((netOpen) => !netOpen)}
          onExport={handleNetlistExport}
          onImportOpen={() => setNetlistImportOpen(true)}
        />
      </div>
    </div>
  );
}

/**
 * App wrapped in ReactFlowProvider so drag-and-drop can resolve flow coordinates.
 * @returns Provider-wrapped application
 */
function AppWithProvider(): React.ReactElement {
  return (

    <ReactFlowProvider>
      <App />
    </ReactFlowProvider>
  );
}

export default AppWithProvider;
