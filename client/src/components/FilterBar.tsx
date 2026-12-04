import { genreLabel, platformOf } from '../labels.ts';
import type { Filters, Owned, Sort, Status } from '../libraryView.ts';
import type { PlatformId } from '../types.ts';
import { PlatformGlyph } from './PlatformBadge.tsx';

const STATUSES: [Status, string][] = [['all', 'Tous'], ['never', 'Jamais joués'], ['played', 'Joués'], ['toRate', 'À noter'], ['rated', 'Notés']];
const SORTS: [Sort, string][] = [['name', 'Nom'], ['rating', 'Note'], ['added', 'Ajout récent'], ['release', 'Date de sortie'], ['playtime', 'Temps de jeu']];
const OWNED: [Owned, string][] = [['all', 'Possédés ou non'], ['owned', 'Que je possède'], ['gone', 'Que je n’ai plus']];

const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

type Props = {
  filters: Filters; sort: Sort; count: number; total: number;
  /** plateformes et genres réellement présents dans la bibliothèque affichée */
  platforms: PlatformId[]; genres: string[];
  onFilters(patch: Partial<Filters>): void; onSort(s: Sort): void;
};

export function FilterBar({ filters, sort, count, total, platforms, genres, onFilters, onSort }: Props) {
  const active = filters.genres.length + (filters.owned !== 'all' ? 1 : 0);
  return (
    <div className="filters">
      <div className="filters-row">
        <input className="search" type="search" placeholder="Chercher un jeu" aria-label="Chercher un jeu" value={filters.q} onChange={(e) => onFilters({ q: e.target.value })} />
        <label className="select">
          <span className="sr">Trier par</span>
          <select value={sort} onChange={(e) => onSort(e.target.value as Sort)}>
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      <div className="chips" role="group" aria-label="Statut">
        {STATUSES.map(([v, l]) => (
          <button key={v} type="button" className="chip" aria-pressed={filters.status === v} onClick={() => onFilters({ status: v })}>{l}</button>
        ))}
        {platforms.length > 1 && (
          <details className="more">
            <summary className="chip">Plateformes{filters.platforms.length > 0 && <b>{filters.platforms.length}</b>}</summary>
            <div className="more-panel more-list" role="group" aria-label="Plateformes">
              {platforms.map((p) => (
                <label key={p} className="check">
                  <input type="checkbox" checked={filters.platforms.includes(p)} onChange={() => onFilters({ platforms: toggle(filters.platforms, p) })} />
                  <PlatformGlyph id={p} />{platformOf(p).name}
                </label>
              ))}
              {filters.platforms.length > 0 && <button type="button" className="link" onClick={() => onFilters({ platforms: [] })}>Toutes les plateformes</button>}
            </div>
          </details>
        )}
        <details className="more">
          <summary className="chip">Genres{active > 0 && <b>{active}</b>}</summary>
          <div className="more-panel">
            <p className="more-title">Genres</p>
            <div className="chips">
              {genres.map((g) => (
                <button key={g} type="button" className="chip" aria-pressed={filters.genres.includes(g)} onClick={() => onFilters({ genres: toggle(filters.genres, g) })}>{genreLabel(g)}</button>
              ))}
            </div>
            <p className="more-title">Possession</p>
            <div className="chips">
              {OWNED.map(([v, l]) => <button key={v} type="button" className="chip" aria-pressed={filters.owned === v} onClick={() => onFilters({ owned: v })}>{l}</button>)}
            </div>
            {active > 0 && <button type="button" className="link" onClick={() => onFilters({ genres: [], owned: 'all' })}>Tout effacer</button>}
          </div>
        </details>
      </div>
      {filters.platforms.length > 0 && (
        <div className="chips" aria-label="Plateformes choisies">
          {platforms.filter((p) => filters.platforms.includes(p)).map((p) => (
            <button key={p} type="button" className="chip chip-x chip-plat" aria-pressed="true" onClick={() => onFilters({ platforms: toggle(filters.platforms, p) })} aria-label={`Retirer ${platformOf(p).name}`}>
              <PlatformGlyph id={p} />{platformOf(p).short}<span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
      <p className="count" aria-live="polite">{count === total ? `${total} jeux` : `${count} sur ${total} jeux`}</p>
    </div>
  );
}
