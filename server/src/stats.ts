import type { Hono } from 'hono';
import { fail, type Ctx } from './app.ts';
import { libraryOf } from './library.ts';
import type { PlatformId } from './platforms.ts';
import { PROGRESS, type Entry, type Stats } from './types.ts';

const round1 = (n: number) => Math.round(n * 10) / 10;
const mean = (l: number[]): number | null => (l.length ? round1(l.reduce((a, b) => a + b, 0) / l.length) : null);
/** Poids de la moyenne générale dans le score d'un genre : un genre peu noté reste proche de la moyenne. */
const PRIOR = 5;
const MIN_RATED = 3;

function countBy<T extends string | number>(keys: T[]): Map<T, number> {
  const m = new Map<T, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}

export function computeStats(entries: Entry[]): Stats {
  const ratings = entries.flatMap((e) => (e.rating === null ? [] : [e.rating]));
  const overall = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : 0;
  const minutes = entries.reduce((n, e) => n + e.ownerships.reduce((m, o) => m + (o.playtimeMinutes ?? 0), 0), 0);

  const genres = new Map<string, { games: number; played: number; ratings: number[] }>();
  for (const e of entries) {
    for (const g of e.game.genres) {
      const s = genres.get(g) ?? { games: 0, played: 0, ratings: [] };
      s.games++;
      if (e.played) s.played++;
      if (e.rating !== null) s.ratings.push(e.rating);
      genres.set(g, s);
    }
  }
  const byGenre = [...genres].map(([genre, s]) => ({ genre, games: s.games, played: s.played, rated: s.ratings.length, averageRating: mean(s.ratings) }))
    .sort((a, b) => b.played - a.played || b.games - a.games || a.genre.localeCompare(b.genre));
  const favoriteGenres = [...genres].filter(([, s]) => s.ratings.length >= MIN_RATED).map(([genre, s]) => {
    const sum = s.ratings.reduce((a, b) => a + b, 0);
    return { genre, score: Math.round(((sum + PRIOR * overall) / (s.ratings.length + PRIOR)) * 100) / 100, averageRating: mean(s.ratings)!, rated: s.ratings.length };
  }).sort((a, b) => b.score - a.score || b.rated - a.rated);

  const desc = <K,>(m: Map<K, number>) => [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  const histogram = countBy(ratings.map(Math.floor));
  return {
    totals: {
      games: entries.length,
      played: entries.filter((e) => e.played).length,
      rated: ratings.length,
      neverPlayed: entries.filter((e) => e.neverPlayed).length,
      notOwnedAnymore: entries.filter((e) => e.ownerships.length > 0 && !e.ownerships.some((o) => o.stillOwned)).length,
      averageRating: mean(ratings),
      steamHours: Math.round(minutes / 60),
    },
    byGenre,
    favoriteGenres,
    byPlatform: desc(countBy(entries.flatMap((e) => e.ownerships.map((o) => o.platform)))).map(([platform, games]) => ({ platform: platform as PlatformId, games })),
    ratingHistogram: Array.from({ length: 11 }, (_, rating) => ({ rating, count: histogram.get(rating) ?? 0 })),
    byReleaseYear: [...countBy(entries.flatMap((e) => (e.game.releaseDate === null ? [] : [new Date(e.game.releaseDate).getUTCFullYear()])))].sort((a, b) => a[0] - b[0]).map(([year, games]) => ({ year, games })),
    byProgress: PROGRESS.map((progress) => ({ progress, games: entries.filter((e) => e.progress === progress).length })).filter((p) => p.games > 0),
    byMode: desc(countBy(entries.flatMap((e) => e.game.modes))).map(([mode, games]) => ({ mode, games })),
    top: entries.filter((e) => e.rating !== null).sort((a, b) => b.rating! - a.rating! || (b.ratedAt ?? 0) - (a.ratedAt ?? 0)).slice(0, 10),
  };
}

export function registerStats(app: Hono, ctx: Ctx): void {
  app.get('/api/stats', async (c) => {
    const user = await ctx.target(c);
    if (user === null) return fail(c, 404, 'membre_inconnu');
    return c.json(computeStats(libraryOf(ctx.db, user)));
  });
}
