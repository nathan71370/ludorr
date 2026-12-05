import type { Hono } from 'hono';
import { body, fail, type Ctx } from './app.ts';
import { forgetActivity, logActivity } from './activity.ts';
import { viewerOf } from './auth.ts';
import { gameById, gameOf, type GameRow } from './games.ts';
import { libraryOf } from './library.ts';
import type { Activity, ActivityKind, Suggestion, Who, Wish } from './types.ts';

/** À partir de cette note, un pote « recommande » le jeu. */
const LOVED = 8;

/** Ce qui se passe entre membres : envies, fil d'activité, suggestions. */
export function registerSocial(app: Hono, ctx: Ctx): void {
  const { db, now } = ctx;

  // ---- envies ----

  app.get('/api/wishes', async (c) => {
    const me = viewerOf(c).userId;
    const g = await ctx.group(c);
    const who = (id: number): Who[] => {
      const m = g?.get(id);
      return m && id !== me ? [{ userId: id, pseudo: m.pseudo }] : [];
    };
    const rows = db.prepare('SELECT w.user_id, w.created_at AS wished_at, g.* FROM wishes w JOIN games g ON g.id = w.game_id ORDER BY w.created_at DESC, w.rowid DESC').all() as unknown as (GameRow & { user_id: number; wished_at: number })[];
    const owners = db.prepare('SELECT DISTINCT e.game_id, e.user_id FROM entries e JOIN ownerships o ON o.entry_id = e.id WHERE o.still_owned = 1 AND e.game_id IN (SELECT game_id FROM wishes)').all() as { game_id: number; user_id: number }[];
    const byGame = new Map<number, Wish>();
    for (const r of rows) {
      if (r.user_id !== me && !g?.has(r.user_id)) continue;
      const w = byGame.get(r.id) ?? { game: gameOf(r), mine: false, iOwn: false, wantedBy: [], ownedBy: [], createdAt: r.wished_at };
      if (r.user_id === me) { w.mine = true; w.createdAt = r.wished_at; } else w.wantedBy.push(...who(r.user_id));
      byGame.set(r.id, w);
    }
    for (const o of owners) {
      const w = byGame.get(o.game_id);
      if (!w) continue;
      if (o.user_id === me) w.iOwn = true; else w.ownedBy.push(...who(o.user_id));
    }
    const byPseudo = (a: Who, b: Who) => a.pseudo.localeCompare(b.pseudo, 'fr');
    const list = [...byGame.values()];
    for (const w of list) { w.wantedBy.sort(byPseudo); w.ownedBy.sort(byPseudo); }
    // Les miennes d'abord, puis celles des autres ; dans chaque groupe, les plus récentes en tête.
    return c.json(list.sort((a, b) => Number(b.mine) - Number(a.mine) || b.createdAt - a.createdAt));
  });

  app.post('/api/wishes', async (c) => {
    const gameId = Number((await body(c)).gameId);
    if (!Number.isInteger(gameId) || !gameById(db, gameId)) return fail(c, 404, 'jeu_inconnu');
    const me = viewerOf(c).userId;
    const res = db.prepare('INSERT OR IGNORE INTO wishes (user_id, game_id, created_at) VALUES (?, ?, ?)').run(me, gameId, now());
    if (res.changes) logActivity(db, me, gameId, 'wished', null, now());
    return c.json({ ok: true });
  });

  app.delete('/api/wishes/:gameId', (c) => {
    const me = viewerOf(c).userId;
    const gameId = Number(c.req.param('gameId'));
    db.prepare('DELETE FROM wishes WHERE user_id = ? AND game_id = ?').run(me, gameId);
    forgetActivity(db, me, gameId, 'wished');
    return c.json({ ok: true });
  });

  // ---- fil d'activité ----

  app.get('/api/activity', async (c) => {
    const me = viewerOf(c).userId;
    const g = await ctx.group(c);
    if (!g) return c.json([]);
    const rows = db.prepare('SELECT a.id AS activity_id, a.user_id, a.kind, a.value, a.at, g.* FROM activity a JOIN games g ON g.id = a.game_id WHERE a.user_id != ? ORDER BY a.at DESC, a.id DESC LIMIT 300').all(me) as unknown as (GameRow & { activity_id: number; user_id: number; kind: ActivityKind; value: string | null; at: number })[];
    const out: Activity[] = rows.flatMap((r) => {
      const m = g.get(r.user_id);
      return m ? [{ id: r.activity_id, userId: r.user_id, pseudo: m.pseudo, kind: r.kind, value: r.value, at: r.at, game: gameOf(r) }] : [];
    });
    return c.json(out.slice(0, 80));
  });

  // ---- suggestions ----

  app.get('/api/suggestions', async (c) => {
    const me = viewerOf(c).userId;
    const g = await ctx.group(c);
    if (!g) return c.json([]);
    const fresh = libraryOf(db, me).filter((e) => e.neverPlayed && e.ownerships.some((o) => o.stillOwned));
    if (!fresh.length) return c.json([]);
    const rows = db.prepare('SELECT game_id, user_id, rating FROM entries WHERE user_id != ? AND rating >= ? ORDER BY rating DESC').all(me, LOVED) as { game_id: number; user_id: number; rating: number }[];
    const fans = new Map<number, Suggestion['fans']>();
    for (const r of rows) {
      const m = g.get(r.user_id);
      if (!m) continue;
      const l = fans.get(r.game_id) ?? [];
      l.push({ userId: r.user_id, pseudo: m.pseudo, rating: r.rating });
      fans.set(r.game_id, l);
    }
    const mean = (l: Suggestion['fans']) => l.reduce((n, f) => n + f.rating, 0) / l.length;
    const out: Suggestion[] = fresh.flatMap((entry) => {
      const f = fans.get(entry.game.id);
      return f ? [{ entry, fans: f }] : [];
    });
    out.sort((a, b) => b.fans.length - a.fans.length || mean(b.fans) - mean(a.fans) || a.entry.game.name.localeCompare(b.entry.game.name, 'fr'));
    return c.json(out.slice(0, 12));
  });
}
