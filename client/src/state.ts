import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import { api } from './api.ts';
import { createLibraryStore, type LibraryState } from './store.ts';
import type { Me } from './types.ts';

export const libraryStore = createLibraryStore(api);
export const useLibrary = <T,>(selector: (s: LibraryState) => T): T => useStore(libraryStore, selector);

export const MeContext = createContext<Me | null>(null);
/** Ask the app to read `/api/me` again, after a setting that changes what the member can do. */
export const ME_CHANGED = 'ludorr:me-changed';
export const refreshMe = () => window.dispatchEvent(new Event(ME_CHANGED));
export const useMe = (): Me => useContext(MeContext)!;
