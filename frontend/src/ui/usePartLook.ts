/**
 * @file usePartLook.ts
 * @description Whether the canvas shows symbols or real parts, remembered in this browser.
 */

import { useCallback, useState } from 'react';
import { readStored, writeStored } from '../logic/browserStore';

const KEY = 'digisim.look';

/** True for real parts, and a way to change it. */
export function usePartLook(): [boolean, () => void] {
  const [isReal, setIsReal] = useState(() => readStored(KEY) === 'real');
  const toggle = useCallback(() => {
    writeStored(KEY, isReal ? 'symbols' : 'real');
    setIsReal(!isReal);
  }, [isReal]);
  return [isReal, toggle];
}
