/**
 * @file useSheets.ts
 * @description Which sheets lie on the canvas. A key or a click opens one, and the same key, Esc or a
 * click on the empty canvas puts it away.
 */

import { useCallback, useMemo, useState } from 'react';

export interface Sheets {
  isTableOpen: boolean;
  toggleTable: () => void;
  close: () => void;
  /** For clicks anywhere on the canvas. */
  onCanvasClick: (event: React.MouseEvent) => void;
}

/** The sheets of the canvas, all put away at the start. */
export function useSheets(): Sheets {
  const [isTableOpen, setIsTableOpen] = useState(false);
  const toggleTable = useCallback(() => setIsTableOpen((open) => !open), []);
  const close = useCallback(() => setIsTableOpen(false), []);
  const onCanvasClick = useCallback(
    ({ target }: React.MouseEvent) => {
      if ((target as Element).classList.contains('react-flow__pane')) close();
    },
    [close]
  );
  return useMemo(() => ({ isTableOpen, toggleTable, close, onCanvasClick }), [isTableOpen, toggleTable, close, onCanvasClick]);
}
