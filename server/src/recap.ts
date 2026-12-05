import type { Hono } from 'hono';
import { fail, type Ctx } from './app.ts';
import { viewerOf } from './auth.ts';
import { gameById } from './games.ts';
import { libraryOf } from './library.ts';
import type { Entry, Recap } from './types.ts';

const round1 = (n: number) => Math.round(n * 10) / 10;
const mean = (l: number[]): number | null => (l.length ? round1(l.reduce((a, b) => a + b, 0) / l.length) : null);
const yearOf = (ms: number) => new Date(ms).getUTCFullYear();

/** Le bilan d'une année pour une bibliothèque. `finishedIds` : fiches passées à « terminé » cette année-là. */
export function computeRecap(entries: Entry[], year: number, finishedIds: Set<number>): Pick<Recap, 'totals' | 'best' | 'finished' | 'genres'> {
  const rated = entries.filter((e) => e.rating !== null && e.ratedAt !== null && yearOf(e.ratedAt) === year);
  const finished = entries.filter((e) => finishedIds.has(e.id));
  const touched = new Map([...rated, ...finished].map((e) => [e.id, e]));
  const genres = new Map<string, number>();
  for (const e of touched.values()) for (const g of e.game.genres) genres.set(g, (genres.get(g) ?? 0) + 1);
  return {
    totals: { added: entries.filter((e) => yearOf(e.createdAt) === year).length, rated: rated.length, finished: finished.length, averageRating: mean(rated.map((e) => e.rating!)) },
    best: [...rated].sort((a, b) => b.rating! - a.rating! || (b.ratedAt ?? 0) - (a.ratedAt ?? 0)).slice(0, 5),
    finished: finished.sort((a, b) => a.game.name.localeCompare(b.game.name, 'fr')),
    genres: [...genres.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([genre, games]) => ({ genre, games })),
  };
}

export function registerRecap(app: Hono, ctx: Ctx): void {
  const { db, now } = ctx;
  app.get('/api/recap', async (c) => {
    const user = await ctx.target(c);
    if (user === null) return fail(c, 404, 'membre_inconnu');
    const raw = c.req.query('year');
    const year = raw === undefined || raw === '' ? yearOf(now()) : Number(raw);
    if (!Number.isInteger(year) || year < 1970 || year > 2200) return fail(c, 400, 'annee_invalide');
    const from = Date.UTC(year, 0, 1), to = Date.UTC(year + 1, 0, 1);

    const entries = libraryOf(db, user);
    const finishedRows = db.prepare("SELECT e.id FROM activity a JOIN entries e ON e.user_id = a.user_id AND e.game_id = a.game_id WHERE a.user_id = ? AND a.kind = 'progress' AND a.value = 'finished' AND a.at >= ? AND a.at < ? AND e.progress = 'finished'").all(user, from, to) as { id: number }[];
    const mine = computeRecap(entries, year, new Set(finishedRows.map((r) => r.id)));

    // Les années où il s'est passé quelque chose, la plus récente d'abord ; l'année en cours y est toujours.
    const years = new Set<number>([yearOf(now())]);
    for (const e of entries) { years.add(yearOf(e.createdAt)); if (e.ratedAt !== null) years.add(yearOf(e.ratedAt)); }

    const g = await ctx.group(c);
    const rows = g ? db.prepare('SELECT user_id, game_id, rating FROM entries WHERE rating IS NOT NULL AND rated_at >= ? AND rated_at < ?').all(from, to) as { user_id: number; game_id: number; rating: number }[] : [];
    const perUser = new Map<number, number[]>();
    const perGame = new Map<number, number[]>();
    for (const r of rows) {
      if (!g!.has(r.user_id) && r.user_id !== viewerOf(c).userId) continue;
      perUser.set(r.user_id, [...(perUser.get(r.user_id) ?? []), r.rating]);
      perGame.set(r.game_id, [...(perGame.get(r.game_id) ?? []), r.rating]);
    }
    const group = [...perUser.entries()].flatMap(([userId, ratings]) => {
      const m = g!.get(userId);
      return m ? [{ userId, pseudo: m.pseudo, rated: ratings.length, averageRating: mean(ratings)! }] : [];
    }).sort((a, b) => b.rated - a.rated || a.pseudo.localeCompare(b.pseudo, 'fr'));
    // Le jeu préféré du groupe : noté par au moins deux membres cette année, meilleure moyenne.
    const shared = [...perGame.entries()].filter(([, l]) => l.length >= 2).sort((a, b) => mean(b[1])! - mean(a[1])! || b[1].length - a[1].length)[0];
    const favorite = shared ? gameById(db, shared[0]) : null;

    const recap: Recap = {
      year, years: [...years].sort((a, b) => b - a), ...mine,
      group: group.length > 1 ? group : [],
      groupFavorite: shared && favorite ? { game: favorite, averageRating: mean(shared[1])!, raters: shared[1].length } : null,
    };
    return c.json(recap);
  });
}
