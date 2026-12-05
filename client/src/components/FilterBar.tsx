import { msgs, tr } from '../i18n.ts';
import { genreLabel, platformOf, progressLabel } from '../labels.ts';
import type { Filters, Owned, Sort, Status } from '../libraryView.ts';
import { PROGRESS, type PlatformId } from '../types.ts';
import { PlatformGlyph } from './PlatformBadge.tsx';

const M = msgs(
  {
    all: 'Tous', never: 'Jamais joués', played: 'Joués', toRate: 'À noter', rated: 'Notés',
    byName: 'Nom', byRating: 'Note', byAdded: 'Ajout récent', byRelease: 'Date de sortie', byPlaytime: 'Temps de jeu',
    ownedAll: 'Possédés ou non', owned: 'Que je possède', gone: 'Que je n’ai plus',
    search: 'Chercher un jeu', sortBy: 'Trier par', status: 'Statut', platforms: 'Plateformes', allPlatforms: 'Toutes les plateformes',
    genres: 'Genres', more: 'Autres filtres', progress: 'Avancement', ownership: 'Possession', clear: 'Tout effacer', chosen: 'Plateformes choisies', remove: (name: string) => `Retirer ${name}`,
    count: (total: number) => `${total} jeux`, countOf: (count: number, total: number) => `${count} sur ${total} jeux`,
  },
  {
    all: 'All', never: 'Never played', played: 'Played', toRate: 'To rate', rated: 'Rated',
    byName: 'Name', byRating: 'Score', byAdded: 'Recently added', byRelease: 'Release date', byPlaytime: 'Playtime',
    ownedAll: 'Owned or not', owned: 'That I own', gone: 'That I no longer own',
    search: 'Search for a game', sortBy: 'Sort by', status: 'Status', platforms: 'Platforms', allPlatforms: 'All platforms',
    genres: 'Genres', more: 'More filters', progress: 'Progress', ownership: 'Ownership', clear: 'Clear all', chosen: 'Chosen platforms', remove: (name) => `Remove ${name}`,
    count: (total) => (total === 1 ? '1 game' : `${total} games`), countOf: (count, total) => `${count} of ${total} games`,
  },
);
const statuses = (t: typeof M.fr): [Status, string][] => [['all', t.all], ['never', t.never], ['played', t.played], ['toRate', t.toRate], ['rated', t.rated]];
const sorts = (t: typeof M.fr): [Sort, string][] => [['name', t.byName], ['rating', t.byRating], ['added', t.byAdded], ['release', t.byRelease], ['playtime', t.byPlaytime]];
const owneds = (t: typeof M.fr): [Owned, string][] => [['all', t.ownedAll], ['owned', t.owned], ['gone', t.gone]];

const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

type Props = {
  filters: Filters; sort: Sort; count: number; total: number;
  /** plateformes et genres réellement présents dans la bibliothèque affichée */
  platforms: PlatformId[]; genres: string[];
  onFilters(patch: Partial<Filters>): void; onSort(s: Sort): void;
};

export function FilterBar({ filters, sort, count, total, platforms, genres, onFilters, onSort }: Props) {
  const t = tr(M);
  const active = filters.genres.length + filters.progress.length + (filters.owned !== 'all' ? 1 : 0);
  return (
    <div className="filters">
      <div className="filters-row">
        <input className="search" type="search" placeholder={t.search} aria-label={t.search} value={filters.q} onChange={(e) => onFilters({ q: e.target.value })} />
        <label className="select">
          <span className="sr">{t.sortBy}</span>
          <select value={sort} onChange={(e) => onSort(e.target.value as Sort)}>
            {sorts(t).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      <div className="chips" role="group" aria-label={t.status}>
        {statuses(t).map(([v, l]) => (
          <button key={v} type="button" className="chip" aria-pressed={filters.status === v} onClick={() => onFilters({ status: v })}>{l}</button>
        ))}
        {platforms.length > 1 && (
          <details className="more">
            <summary className="chip">{t.platforms}{filters.platforms.length > 0 && <b>{filters.platforms.length}</b>}</summary>
            <div className="more-panel more-list" role="group" aria-label={t.platforms}>
              {platforms.map((p) => (
                <label key={p} className="check">
                  <input type="checkbox" checked={filters.platforms.includes(p)} onChange={() => onFilters({ platforms: toggle(filters.platforms, p) })} />
                  <PlatformGlyph id={p} />{platformOf(p).name}
                </label>
              ))}
              {filters.platforms.length > 0 && <button type="button" className="link" onClick={() => onFilters({ platforms: [] })}>{t.allPlatforms}</button>}
            </div>
          </details>
        )}
        <details className="more">
          <summary className="chip">{t.more}{active > 0 && <b>{active}</b>}</summary>
          <div className="more-panel">
            <p className="more-title">{t.genres}</p>
            <div className="chips">
              {genres.map((g) => (
                <button key={g} type="button" className="chip" aria-pressed={filters.genres.includes(g)} onClick={() => onFilters({ genres: toggle(filters.genres, g) })}>{genreLabel(g)}</button>
              ))}
            </div>
            <p className="more-title">{t.progress}</p>
            <div className="chips">
              {PROGRESS.map((p) => <button key={p} type="button" className="chip" aria-pressed={filters.progress.includes(p)} onClick={() => onFilters({ progress: toggle(filters.progress, p) })}>{progressLabel(p)}</button>)}
            </div>
            <p className="more-title">{t.ownership}</p>
            <div className="chips">
              {owneds(t).map(([v, l]) => <button key={v} type="button" className="chip" aria-pressed={filters.owned === v} onClick={() => onFilters({ owned: v })}>{l}</button>)}
            </div>
            {active > 0 && <button type="button" className="link" onClick={() => onFilters({ genres: [], progress: [], owned: 'all' })}>{t.clear}</button>}
          </div>
        </details>
      </div>
      {filters.platforms.length > 0 && (
        <div className="chips" aria-label={t.chosen}>
          {platforms.filter((p) => filters.platforms.includes(p)).map((p) => (
            <button key={p} type="button" className="chip chip-x chip-plat" aria-pressed="true" onClick={() => onFilters({ platforms: toggle(filters.platforms, p) })} aria-label={t.remove(platformOf(p).name)}>
              <PlatformGlyph id={p} />{platformOf(p).short}<span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
      <p className="count" aria-live="polite">{count === total ? t.count(total) : t.countOf(count, total)}</p>
    </div>
  );
}
