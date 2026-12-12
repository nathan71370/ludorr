import { useMemo } from 'react';
import { FilterBar } from '../components/FilterBar.tsx';
import { GameGrid } from '../components/GameGrid.tsx';
import { msgs, tr } from '../i18n.ts';
import { applyView, DEFAULT_FILTERS, genresOf, sagasOf, type Filters, type Sort } from '../libraryView.ts';
import { PLATFORMS, type Entry, type PlatformId } from '../types.ts';

const M = msgs(
  { noMatch: 'Aucun jeu ne correspond à ces filtres.', clear: 'Effacer les filtres' },
  { noMatch: 'No games match these filters.', clear: 'Clear filters' },
);

type Props = {
  entries: Entry[]; filters: Filters; sort: Sort;
  onFilters(patch: Partial<Filters>): void; onSort(s: Sort): void;
  href(e: Entry): string;
  /** ce qu'on montre quand la bibliothèque est vide */
  empty: React.ReactNode;
};

/** La grille filtrable : la mienne, ou celle d'un autre membre en lecture seule. */
export function LibraryView({ entries, filters, sort, onFilters, onSort, href, empty }: Props) {
  const t = tr(M);
  const shown = useMemo(() => applyView(entries, filters, sort), [entries, filters, sort]);
  const genres = useMemo(() => genresOf(entries), [entries]);
  const sagas = useMemo(() => sagasOf(entries), [entries]);
  const platforms = useMemo(() => {
    const used = new Set(entries.flatMap((e) => e.ownerships.map((o) => o.platform)));
    return PLATFORMS.map((p) => p.id as PlatformId).filter((id) => used.has(id));
  }, [entries]);

  if (!entries.length) return <div className="empty">{empty}</div>;
  return (
    <>
      <FilterBar filters={filters} sort={sort} count={shown.length} total={entries.length} platforms={platforms} genres={genres} sagas={sagas} onFilters={onFilters} onSort={onSort} />
      {shown.length ? <GameGrid entries={shown} href={href} /> : (
        <div className="empty">
          <p>{t.noMatch}</p>
          <button type="button" className="btn" onClick={() => onFilters(DEFAULT_FILTERS)}>{t.clear}</button>
        </div>
      )}
    </>
  );
}
