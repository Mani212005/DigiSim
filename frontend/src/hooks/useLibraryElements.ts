/**
 * @file useLibraryElements.ts
 * @description The user's own elements, kept up to date while they are saved, renamed or deleted.
 */

import { useSyncExternalStore } from 'react';
import { readLibrary, subscribeToLibrary } from '../logic/library/personalLibrary';

/** The elements in My Library. */
export const useLibraryElements = (): ReturnType<typeof readLibrary> => useSyncExternalStore(subscribeToLibrary, readLibrary);
