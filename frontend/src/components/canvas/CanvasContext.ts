/**
 * @file CanvasContext.ts
 * @description What every part on the canvas needs besides its own data: what its pins carry, whether
 * parts look like symbols or like the real thing, and the way to change a value.
 */

import { createContext, useContext } from 'react';
import type { UpdateNodeData } from '../../types';
import { NO_LEVELS } from './levels';
import type { CircuitLevels } from './levels';
import type { NamePlace } from './namePlaces';

export interface CanvasContents {
  levels: CircuitLevels;
  /** Real parts instead of symbols. */
  isReal: boolean;
  updateNodeData: UpdateNodeData;
}

interface Shared extends CanvasContents {
  /** Names that make room for a wire, by id of the part. */
  names?: ReadonlyMap<string, NamePlace>;
}

export const CanvasContext = createContext<Shared>({ levels: NO_LEVELS, isReal: false, updateNodeData: () => {} });

export const useCanvas = (): Shared => useContext(CanvasContext);
