/**
 * @file CanvasContext.ts
 * @description What every part on the canvas needs besides its own data: what its pins carry, whether
 * parts look like symbols or like the real thing, and the way to change a value.
 */

import { createContext, useContext } from 'react';
import type { UpdateNodeData } from '../../types';
import { NO_LEVELS } from './levels';
import type { CircuitLevels } from './levels';

export interface CanvasContents {
  levels: CircuitLevels;
  /** Real parts instead of symbols. */
  isReal: boolean;
  updateNodeData: UpdateNodeData;
}

export const CanvasContext = createContext<CanvasContents>({ levels: NO_LEVELS, isReal: false, updateNodeData: () => {} });

export const useCanvas = (): CanvasContents => useContext(CanvasContext);
