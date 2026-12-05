import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Api } from './api.ts';
import { DEFAULT_FILTERS, type Filters, type Sort } from './libraryView.ts';
import type { Entry, Progress } from './types.ts';
import { msgs, tr } from './i18n.ts';

const M = msgs(
  { load: 'Impossible de charger ta bibliothèque. Recharge la page.', save: 'La modification n’a pas pu être enregistrée. Réessaie.', remove: 'Le jeu n’a pas pu être supprimé. Réessaie.' },
  { load: 'Could not load your library. Reload the page.', save: 'The change could not be saved. Try again.', remove: 'The game could not be removed. Try again.' },
);

export type LibraryState = {
  library: Entry[];
  loaded: boolean;
  filters: Filters;
  sort: Sort;
  /** message à montrer au membre, déjà rédigé */
  error: string | null;
  load(): Promise<void>;
  /** Modifie une fiche : l'écran change tout de suite, et revient en arrière si l'enregistrement échoue. */
  update(id: number, patch: { rating?: number | null; review?: string | null; played?: boolean; progress?: Progress | null }): Promise<void>;
  /** Remplace (ou ajoute) une fiche renvoyée par le serveur. */
  put(entry: Entry): void;
  remove(id: number): Promise<void>;
  setFilters(patch: Partial<Filters>): void;
  setSort(sort: Sort): void;
  clearError(): void;
};

export function createLibraryStore(api: Pick<Api, 'library' | 'patchEntry' | 'deleteEntry'>): StoreApi<LibraryState> {
  return createStore<LibraryState>((set, get) => {
    const replace = (entry: Entry) => set({ library: get().library.map((e) => (e.id === entry.id ? entry : e)) });
    return {
      library: [],
      loaded: false,
      filters: DEFAULT_FILTERS,
      sort: 'name',
      error: null,
      async load() {
        try {
          set({ library: await api.library(), loaded: true });
        } catch {
          set({ loaded: true, error: tr(M).load });
        }
      },
      async update(id, patch) {
        const before = get().library.find((e) => e.id === id);
        if (!before) return;
        replace({ ...before, ...patch });
        try {
          replace(await api.patchEntry(id, patch));
        } catch {
          replace(before);
          set({ error: tr(M).save });
        }
      },
      put(entry) {
        if (get().library.some((e) => e.id === entry.id)) replace(entry);
        else set({ library: [...get().library, entry] });
      },
      async remove(id) {
        const before = get().library;
        set({ library: before.filter((e) => e.id !== id) });
        try {
          await api.deleteEntry(id);
        } catch {
          set({ library: before, error: tr(M).remove });
        }
      },
      setFilters: (patch) => set({ filters: { ...get().filters, ...patch } }),
      setSort: (sort) => set({ sort }),
      clearError: () => set({ error: null }),
    };
  });
}
