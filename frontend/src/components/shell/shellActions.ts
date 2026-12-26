/**
 * @file shellActions.ts
 * @description Everything the header and the command bar can do, so that both offer the same things.
 */

import type { Tool } from '../../hooks/useCanvasTools';
import type { Theme } from '../../ui/useTheme';
import type { LibraryComponent, SheetName, TechNode } from '../../types';

export interface ShellActions {
  isRunning: boolean;
  toggleRun: () => void;
  step: () => void;
  restart: () => void;

  /** Left out when there is nothing to undo or redo. */
  undo?: () => void;
  redo?: () => void;

  openProjects: () => void;
  /** Only with an open project. */
  openInventory?: () => void;
  closeProject?: () => void;
  openExamples: () => void;
  importNetlist: () => void;
  exportJson: () => void;
  exportSpice: () => void;
  exportSpectre: () => void;
  exportGerber: () => void;
  clearCanvas: () => void;

  addPart: (type: string, label: string, data?: Record<string, unknown>) => void;
  boardParts: LibraryComponent[];
  addBoardPart: (part: LibraryComponent) => void;
  /** The user's own elements. */
  elements: readonly { readonly id: string; readonly name: string; readonly pins: { readonly length: number } }[];
  /** Tell the user that something went wrong. */
  report: (problem: string) => void;

  /** The named parts on the canvas, and a way to each. */
  placed: readonly { readonly id: string; readonly name: string; readonly kind: string }[];
  goTo: (id: string) => void;
  selectAll: () => void;
  /** Only while more than one part is selected. */
  combine?: () => void;
  clearInputs: () => void;

  process: TechNode;
  setProcess: (process: TechNode) => void;

  isGraphOpen: boolean;
  toggleGraph: () => void;
  openSheet?: SheetName;
  toggleSheet: (name: SheetName) => void;
  toggleNetlist: () => void;
  toggleTerminal: () => void;
  toggleAssistant: () => void;
  toggleBoardView: () => void;
  /** What dragging on the canvas does. */
  tool: Tool;
  setTool: (tool: Tool) => void;
  /** Real parts instead of symbols. */
  isReal: boolean;
  toggleLook: () => void;
  fitView: () => void;
  /** Only while something that can be opened is selected. */
  openSelected?: () => void;
  /** Only while an element is open. */
  leaveElement?: () => void;

  openGuide: () => void;
  openShortcuts: () => void;
  theme: Theme;
  toggleTheme: () => void;
}
