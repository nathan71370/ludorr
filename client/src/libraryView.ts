import { PLATFORMS, type Entry, type Ownership, type PlatformId, type Progress } from './types.ts';

export type Status = 'all' | 'never' | 'played' | 'toRate' | 'rated';
export type Owned = 'all' | 'owned' | 'gone';
export type Sort = 'name' | 'rating' | 'added' | 'release' | 'playtime';
export type Filters = { q: string; platforms: PlatformId[]; genres: string[]; status: Status; owned: Owned; progress: Progress[]; sagas: string[] };

export const DEFAULT_FILTERS: Filters = { q: '', platforms: [], genres: [], status: 'all', owned: 'all', progress: [], sagas: [] };

/** Minuscules, sans accents, espaces réduits : pour comparer ce que tape quelqu'un. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const RANK = new Map<string, number>(PLATFORMS.map((p, i) => [p.id, i]));
/** Les plateformes d'une fiche dans l'ordre fixe de la liste des plateformes : deux jeux sur Xbox et Switch les montrent dans le même ordre. */
export const ownershipsInOrder = (e: Entry): Ownership[] => [...e.ownerships].sort((a, b) => (RANK.get(a.platform) ?? 99) - (RANK.get(b.platform) ?? 99));

export const playtime = (e: Entry): number => e.ownerships.reduce((n, o) => n + (o.playtimeMinutes ?? 0), 0);
/** Plus possédé = aucune plateforme où on l'a encore. */
export const isGone = (e: Entry): boolean => !e.ownerships.some((o) => o.stillOwned);

function matches(e: Entry, f: Filters, q: string): boolean {
  if (q && !fold(e.game.name).includes(q)) return false;
  if (f.platforms.length && !e.ownerships.some((o) => f.platforms.includes(o.platform))) return false;
  if (f.genres.length && !e.game.genres.some((g) => f.genres.includes(g))) return false;
  if (f.status === 'never' && !e.neverPlayed) return false;
  if (f.status === 'played' && !e.played) return false;
  if (f.status === 'toRate' && !(e.played && e.rating === null)) return false;
  if (f.status === 'rated' && e.rating === null) return false;
  if (f.progress.length && !(e.progress && f.progress.includes(e.progress))) return false;
  if (f.sagas.length && !(e.game.sagas ?? []).some((s) => f.sagas.includes(s))) return false;
  if (f.owned === 'owned' && isGone(e)) return false;
  if (f.owned === 'gone' && !isGone(e)) return false;
  return true;
}

const byName = (a: Entry, b: Entry) => a.game.name.localeCompare(b.game.name, 'fr', { sensitivity: 'base' });
/** Tri décroissant sur une valeur, les fiches sans valeur à la fin, puis par nom. */
const desc = (value: (e: Entry) => number | null) => (a: Entry, b: Entry) => {
  const x = value(a), y = value(b);
  if (x === y) return byName(a, b);
  if (x === null) return 1;
  if (y === null) return -1;
  return y - x;
};

const SORTS: Record<Sort, (a: Entry, b: Entry) => number> = {
  name: byName,
  rating: desc((e) => e.rating),
  added: desc((e) => e.createdAt),
  release: desc((e) => e.game.releaseDate),
  playtime: desc((e) => playtime(e) || null),
};

export function applyView(library: Entry[], filters: Filters, sort: Sort): Entry[] {
  const q = fold(filters.q);
  return library.filter((e) => matches(e, filters, q)).sort(SORTS[sort]);
}

/** Joués mais pas encore notés. */
export const toRate = (library: Entry[]): Entry[] => library.filter((e) => e.played && e.rating === null).sort(byName);

export function genresOf(library: Entry[]): string[] {
  const count = new Map<string, number>();
  for (const e of library) for (const g of e.game.genres) count.set(g, (count.get(g) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
}

export type SagaCount = { name: string; count: number };
/** Sagas worth offering as a filter: those carried by at least two games of the library, by name. */
export function sagasOf(library: Entry[]): SagaCount[] {
  const count = new Map<string, number>();
  for (const e of library) for (const s of new Set(e.game.sagas ?? [])) count.set(s, (count.get(s) ?? 0) + 1);
  return [...count.entries()].filter(([, n]) => n >= 2).map(([name, n]) => ({ name, count: n })).sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
}
