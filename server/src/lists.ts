import type { DatabaseSync } from 'node:sqlite';
import type { Context, Hono } from 'hono';
import { body, fail, type Ctx } from './app.ts';
import { viewerOf } from './auth.ts';
import { gameById, gameOf, type GameRow } from './games.ts';
import type { GameList, ListSummary } from './types.ts';

type ListRow = { id: number; user_id: number; name: string; ranked: number };

const gamesOf = (db: DatabaseSync, listId: number) =>
  (db.prepare('SELECT g.* FROM list_items i JOIN games g ON g.id = i.game_id WHERE i.list_id = ? ORDER BY i.position, i.rowid').all(listId) as unknown as GameRow[]).map(gameOf);

/** Listes de jeux d'un membre : un top, des jeux à faire en coop… Les autres membres les lisent. */
export function registerLists(app: Hono, ctx: Ctx): void {
  const { db, now } = ctx;
  const row = (c: Context) => db.prepare('SELECT * FROM lists WHERE id = ?').get(Number(c.req.param('id')) || 0) as ListRow | undefined;
  /** La liste, seulement si elle est à moi. */
  const mine = (c: Context) => {
    const l = row(c);
    return l && l.user_id === viewerOf(c).userId ? l : undefined;
  };
  const full = (l: ListRow, me: number, owner: string): GameList => ({ id: l.id, name: l.name, ranked: !!l.ranked, mine: l.user_id === me, userId: l.user_id, owner, games: gamesOf(db, l.id) });
  const answer = (c: Context, id: number) => {
    const v = viewerOf(c);
    return c.json(full(db.prepare('SELECT * FROM lists WHERE id = ?').get(id) as ListRow, v.userId, v.pseudo));
  };
  const cleanName = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 80) : '');
  const touch = (id: number) => db.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').run(now(), id);

  app.get('/api/lists', async (c) => {
    const user = await ctx.target(c);
    if (user === null) return fail(c, 404, 'membre_inconnu');
    const lists = db.prepare('SELECT * FROM lists WHERE user_id = ? ORDER BY updated_at DESC, id DESC').all(user) as unknown as ListRow[];
    const out: ListSummary[] = lists.map((l) => {
      const games = gamesOf(db, l.id);
      return { id: l.id, name: l.name, ranked: !!l.ranked, count: games.length, gameIds: games.map((g) => g.id), covers: games.slice(0, 4).map((g) => ({ name: g.name, coverImageId: g.coverImageId })) };
    });
    return c.json(out);
  });

  app.post('/api/lists', async (c) => {
    const b = await body(c);
    const name = cleanName(b.name);
    if (!name) return fail(c, 400, 'nom_requis');
    const res = db.prepare('INSERT INTO lists (user_id, name, ranked, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(viewerOf(c).userId, name, b.ranked === true ? 1 : 0, now(), now());
    return answer(c, Number(res.lastInsertRowid));
  });

  app.get('/api/lists/:id', async (c) => {
    const l = row(c);
    const me = viewerOf(c).userId;
    if (!l) return fail(c, 404, 'liste_inconnue');
    if (l.user_id === me) return answer(c, l.id);
    const owner = (await ctx.group(c))?.get(l.user_id);
    if (!owner) return fail(c, 404, 'liste_inconnue');
    return c.json(full(l, me, owner.pseudo));
  });

  app.patch('/api/lists/:id', async (c) => {
    const l = mine(c);
    if (!l) return fail(c, 404, 'liste_inconnue');
    const b = await body(c);
    if ('name' in b) {
      const name = cleanName(b.name);
      if (!name) return fail(c, 400, 'nom_requis');
      db.prepare('UPDATE lists SET name = ? WHERE id = ?').run(name, l.id);
    }
    if ('ranked' in b) db.prepare('UPDATE lists SET ranked = ? WHERE id = ?').run(b.ranked === true ? 1 : 0, l.id);
    if ('order' in b) {
      // Le nouvel ordre doit contenir exactement les jeux de la liste.
      const current = gamesOf(db, l.id).map((g) => g.id);
      const order = Array.isArray(b.order) ? (b.order as unknown[]).map(Number) : [];
      if (order.length !== current.length || new Set(order).size !== order.length || !order.every((id) => current.includes(id))) return fail(c, 400, 'ordre_invalide');
      const set = db.prepare('UPDATE list_items SET position = ? WHERE list_id = ? AND game_id = ?');
      order.forEach((gameId, i) => set.run(i, l.id, gameId));
    }
    touch(l.id);
    return answer(c, l.id);
  });

  app.delete('/api/lists/:id', (c) => {
    const l = mine(c);
    if (!l) return fail(c, 404, 'liste_inconnue');
    db.prepare('DELETE FROM lists WHERE id = ?').run(l.id);
    return c.json({ ok: true });
  });

  app.put('/api/lists/:id/games/:gameId', (c) => {
    const l = mine(c);
    if (!l) return fail(c, 404, 'liste_inconnue');
    const gameId = Number(c.req.param('gameId'));
    if (!Number.isInteger(gameId) || !gameById(db, gameId)) return fail(c, 404, 'jeu_inconnu');
    const last = (db.prepare('SELECT MAX(position) AS p FROM list_items WHERE list_id = ?').get(l.id) as { p: number | null }).p;
    db.prepare('INSERT OR IGNORE INTO list_items (list_id, game_id, position) VALUES (?, ?, ?)').run(l.id, gameId, (last ?? -1) + 1);
    touch(l.id);
    return answer(c, l.id);
  });

  app.delete('/api/lists/:id/games/:gameId', (c) => {
    const l = mine(c);
    if (!l) return fail(c, 404, 'liste_inconnue');
    db.prepare('DELETE FROM list_items WHERE list_id = ? AND game_id = ?').run(l.id, Number(c.req.param('gameId')));
    touch(l.id);
    return answer(c, l.id);
  });
}
