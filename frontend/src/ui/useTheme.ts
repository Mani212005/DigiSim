/**
 * @file useTheme.ts
 * @description Light or dark, remembered in this browser. Light until the user asks for dark.
 */

import { useCallback, useLayoutEffect, useState } from 'react';
import { readStored, writeStored } from '../logic/browserStore';

export type Theme = 'light' | 'dark';

const KEY = 'digisim.theme';

/** The current theme, and a way to change to the other one. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (readStored(KEY) === 'dark' ? 'dark' : 'light'));

  // Before the first paint, so that a dark page never starts with a white flash.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggle = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    writeStored(KEY, next);
    setTheme(next);
  }, [theme]);

  return [theme, toggle];
}
