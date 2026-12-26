/**
 * @file useShortcuts.ts
 * @description The keys that work anywhere on the page: Cmd with J, Z, Shift Z, Y, D, A and G; Delete,
 * Space, 0, ?, Esc, G, T and P; and V, W and H for the tools.
 */

import { useEffect, useRef } from 'react';
import { TOOL_KEYS } from './useCanvasTools';
import type { Tool } from './useCanvasTools';
import type { SheetName } from '../types';

export interface Shortcuts {
  undo: () => void;
  redo: () => void;
  duplicate: () => void;
  remove: () => void;
  selectAll: () => void;
  /** Only while more than one part is selected. */
  combine?: () => void;
  toggleRun: () => void;
  toggleTerminal: () => void;
  toggleShortcuts: () => void;
  toggleGraph: () => void;
  toggleSheet: (name: SheetName) => void;
  fitView: () => void;
  setTool: (tool: Tool) => void;
  /** Esc: close what lies on top, or go one level out. */
  leave: () => void;
}

const isTyping = (target: HTMLElement | null): boolean =>
  target !== null &&
  ((target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range') || ['TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);

/** Listen to the keys for as long as the page is there. */
export function useShortcuts(shortcuts: Shortcuts): void {
  const latest = useRef(shortcuts);
  useEffect(() => {
    latest.current = shortcuts;
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const now = latest.current;
      const target = event.target as HTMLElement | null;
      const key = event.key.toLowerCase();
      const withCommand = event.ctrlKey || event.metaKey;

      if (withCommand && key === 'j') {
        event.preventDefault();
        now.toggleTerminal();
        return;
      }
      // Typing in a field keeps its own undo, delete and letters.
      if (isTyping(target)) return;

      if (withCommand) {
        const action = { z: event.shiftKey ? now.redo : now.undo, y: now.redo, d: now.duplicate, a: now.selectAll, g: now.combine }[key];
        if (!action) return;
        event.preventDefault();
        action();
      } else if (key === 'delete' || key === 'backspace') {
        event.preventDefault();
        now.remove();
      } else if (key === '?' || (event.shiftKey && key === '/')) {
        event.preventDefault();
        now.toggleShortcuts();
      } else if (key === 'escape') {
        now.leave();
      } else if (event.code === 'Space' && !target?.closest('button')) {
        event.preventDefault();
        now.toggleRun();
      } else if (key === '0') {
        now.fitView();
      } else if (key === 'g') {
        now.toggleGraph();
      } else if (key === 't') {
        now.toggleSheet('table');
      } else if (key === 'p') {
        now.toggleSheet('problems');
      } else if (TOOL_KEYS[key]) {
        now.setTool(TOOL_KEYS[key]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
