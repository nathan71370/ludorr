import { m } from './i18n.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { body, fail, type Ctx } from './app.ts';
import { IgdbUnavailableError } from './igdb.ts';
import type { Game } from './types.ts';

export type GameRow = { id: number; igdb_id: number | null; name: string; cover_image_id: string | null; release_date: number | null; genres: string; themes: string; modes: string; summary: string | null; ttb_minutes?: number | null; sagas?: string | null };

const list = (json: string): string[] => {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export function gameOf(row: GameRow): Game {
  return { id: row.id, igdbId: row.igdb_id, name: row.name, coverImageId: row.cover_image_id, releaseDate: row.release_date, genres: list(row.genres), themes: list(row.themes), modes: list(row.modes), summary: row.summary, timeToBeatMinutes: row.ttb_minutes ?? null, sagas: list(row.sagas ?? '[]') };
}

/**
 * Enregistre un jeu dans le cache local et renvoie son identifiant.
 * Un jeu IGDB déjà connu est mis à jour ; un jeu « hors base » (igdbId nul) est toujours inséré.
 */
export function upsertGame(db: DatabaseSync, g: Omit<Game, 'id'>, now: number): number {
  // Sagas only come with a game freshly read from the game database: a caller without them leaves the stored ones alone.
  const saveSagas = (id: number) => {
    if (g.sagas !== undefined) db.prepare('UPDATE games SET sagas = ?, sagas_checked_at = ? WHERE id = ?').run(JSON.stringify(g.sagas), now, id);
  };
  const values = [g.name, g.coverImageId, g.releaseDate, JSON.stringify(g.genres), JSON.stringify(g.themes), JSON.stringify(g.modes), g.summary, now] as const;
  if (g.igdbId !== null) {
    const known = db.prepare('SELECT id FROM games WHERE igdb_id = ?').get(g.igdbId) as { id: number } | undefined;
    if (known) {
      db.prepare('UPDATE games SET name = ?, cover_image_id = ?, release_date = ?, genres = ?, themes = ?, modes = ?, summary = ?, fetched_at = ? WHERE id = ?').run(...values, known.id);
      saveSagas(known.id);
      return known.id;
    }
  }
  const res = db.prepare('INSERT INTO games (name, cover_image_id, release_date, genres, themes, modes, summary, fetched_at, igdb_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...values, g.igdbId);
  const id = Number(res.lastInsertRowid);
  saveSagas(id);
  return id;
}

export function gameById(db: DatabaseSync, id: number): Game | null {
  const row = db.prepare('SELECT * FROM games WHERE id = ?').get(id) as GameRow | undefined;
  return row ? gameOf(row) : null;
}

// ---- routes : recherche IGDB et ajout au cache ----

const strings = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 60).slice(0, max) : []);

export function registerGames(app: Hono, { db, now, igdb }: Ctx): void {
  const down = (c: Parameters<typeof fail>[0]) => fail(c, 503, 'igdb_unavailable', m('La base de jeux ne répond pas. Réessaie dans un instant.', 'The game database is not responding. Try again in a moment.'));

  app.get('/api/search', async (c) => {
    if (!igdb) return down(c);
    const q = (c.req.query('q') ?? '').trim().slice(0, 80);
    if (q.length < 2) return c.json([]);
    try {
      return c.json(await igdb.search(q));
    } catch (err) {
      if (err instanceof IgdbUnavailableError) return down(c);
      throw err;
    }
  });

  app.post('/api/games', async (c) => {
    if (!igdb) return down(c);
    const igdbId = Number((await body(c)).igdbId);
    if (!Number.isInteger(igdbId)) return fail(c, 400, 'jeu_invalide');
    try {
      const [g] = await igdb.byIds([igdbId]);
      if (!g) return fail(c, 404, 'jeu_inconnu');
      const { platformHints: _hints, ...game } = g;
      return c.json({ gameId: upsertGame(db, game, now()) });
    } catch (err) {
      if (err instanceof IgdbUnavailableError) return down(c);
      throw err;
    }
  });

  // Jeu absent d'IGDB : nom libre, genres choisis à la main.
  app.post('/api/games/custom', async (c) => {
    const b = await body(c);
    const name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : '';
    if (!name) return fail(c, 400, 'nom_requis', m('Donne un nom au jeu.', 'Give the game a name.'));
    return c.json({ gameId: upsertGame(db, { igdbId: null, name, coverImageId: null, releaseDate: null, genres: strings(b.genres, 8), themes: [], modes: strings(b.modes, 6), summary: null }, now()) });
  });
}
