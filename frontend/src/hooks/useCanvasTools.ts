/**
 * @file useCanvasTools.ts
 * @description What dragging on the canvas does: select, draw wires or move the view. On a touch
 * screen a finger moves the view, and a long press turns it into selecting.
 */

import { useCallback, useMemo, useRef, useState } from 'react';

export type Tool = 'select' | 'wire' | 'pan';

/** The key of each tool. */
export const TOOL_KEYS: Record<string, Tool> = { v: 'select', w: 'wire', h: 'pan' };

const LONG_PRESS_MS = 550;

export interface CanvasTools {
  tool: Tool;
  setTool: (tool: Tool) => void;
  /** Touch only: a finger draws a selection box. */
  isFingerSelecting: boolean;
  stopFingerSelecting: () => void;
  /** For the element around the canvas; empty without a touch screen. */
  touch: Partial<Pick<React.DOMAttributes<HTMLElement>, 'onTouchStart' | 'onTouchMove' | 'onTouchEnd'>>;
}

/** The tools of one canvas. */
export function useCanvasTools(isTouch: boolean): CanvasTools {
  const [tool, setTool] = useState<Tool>('select');
  const [isFingerSelecting, setIsFingerSelecting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const touch = useMemo<CanvasTools['touch']>(() => {
    if (!isTouch) return {};
    const cancel = (): void => clearTimeout(timer.current);
    return {
      onTouchStart: (event) => {
        if (event.touches.length !== 1) return;
        timer.current = setTimeout(() => {
          setIsFingerSelecting(true);
          navigator.vibrate?.(30);
        }, LONG_PRESS_MS);
      },
      onTouchMove: cancel,
      onTouchEnd: cancel,
    };
  }, [isTouch]);

  return { tool, setTool, isFingerSelecting, stopFingerSelecting: useCallback(() => setIsFingerSelecting(false), []), touch };
}
