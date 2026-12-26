/**
 * @file useSheets.ts
 * @description Which sheet lies on the canvas. A key or a click opens it, and the same key, Esc or a
 * click on the empty canvas puts it away.
 */

import { useCallback, useMemo, useState } from 'react';
import type { SheetName } from '../../types';

export interface Sheets {
  open?: SheetName;
  toggle: (name: SheetName) => void;
  close: () => void;
  /** For clicks anywhere on the canvas. */
  onCanvasClick: (event: React.MouseEvent) => void;
}

/** The sheets of the canvas, put away at the start. One at a time, so that the circuit stays in sight. */
export function useSheets(): Sheets {
  const [open, setOpen] = useState<SheetName>();
  const toggle = useCallback((name: SheetName) => setOpen((now) => (now === name ? undefined : name)), []);
  const close = useCallback(() => setOpen(undefined), []);
  const onCanvasClick = useCallback(
    ({ target }: React.MouseEvent) => {
      if ((target as Element).classList.contains('react-flow__pane')) close();
    },
    [close]
  );
  return useMemo(() => ({ open, toggle, close, onCanvasClick }), [open, toggle, close, onCanvasClick]);
}
