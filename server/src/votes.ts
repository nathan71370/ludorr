import type { Context, Hono } from 'hono';
import { body, fail, type Ctx } from './app.ts';
import { viewerOf } from './auth.ts';
import { gameById, gameOf, type GameRow } from './games.ts';
import { m } from './i18n.ts';
import { notify } from './notifications.ts';
import type { Game, Vote, Who } from './types.ts';

const SUGGESTED = 4, MIN_OPTIONS = 2, MAX_OPTIONS = 8, MAX_MEMBERS = 12;
/** Un vote clos reste visible une demi-journée, le temps de la soirée. */
const KEEP_CLOSED = 12 * 3_600_000;

type VoteRow = { id: number; created_by: number; created_at: number; closed_at: number | null; winner_game_id: number | null };

/** Votes pour choisir à quoi jouer : quelques jeux que tout le monde a, chacun approuve ceux qui lui vont. */
export function registerVotes(app: Hono, ctx: Ctx): void {
  const { db, now, random } = ctx;

  /** Les jeux que tous ces membres ont encore, par nom. */
  function commonGames(userIds: number[]): Game[] {
    const marks = userIds.map(() => '?').join(',');
    const rows = db.prepare(`
      SELECT g.* FROM games g
      WHERE (SELECT COUNT(DISTINCT e.user_id) FROM entries e
             WHERE e.game_id = g.id AND e.user_id IN (${marks})
               AND EXISTS (SELECT 1 FROM ownerships o WHERE o.entry_id = e.id AND o.still_owned = 1)) = ?
      ORDER BY g.name COLLATE NOCASE
    `).all(...userIds, userIds.length) as unknown as GameRow[];
    return rows.map(gameOf);
  }

  const memberIds = (voteId: number) => (db.prepare('SELECT user_id FROM vote_members WHERE vote_id = ?').all(voteId) as { user_id: number }[]).map((r) => r.user_id);

  async function view(c: Context, v: VoteRow): Promise<Vote> {
    const me = viewerOf(c).userId;
    const g = await ctx.group(c);
    const who = (id: number): Who => ({ userId: id, pseudo: id === me ? viewerOf(c).pseudo : g?.get(id)?.pseudo ?? '?' });
    const byPseudo = (a: Who, b: Who) => a.pseudo.localeCompare(b.pseudo, 'fr');
    const members = (db.prepare('SELECT user_id, voted_at FROM vote_members WHERE vote_id = ?').all(v.id) as { user_id: number; voted_at: number | null }[])
      .map((r) => ({ ...who(r.user_id), voted: r.voted_at !== null }))
      .sort((a, b) => Number(b.userId === v.created_by) - Number(a.userId === v.created_by) || byPseudo(a, b));
    const ballots = db.prepare('SELECT user_id, game_id FROM vote_ballots WHERE vote_id = ?').all(v.id) as { user_id: number; game_id: number }[];
    const games = db.prepare('SELECT g.* FROM vote_options o JOIN games g ON g.id = o.game_id WHERE o.vote_id = ? ORDER BY g.name COLLATE NOCASE').all(v.id) as unknown as GameRow[];
    const options = games.map((row) => {
      const voters = ballots.filter((b) => b.game_id === row.id).map((b) => who(b.user_id)).sort(byPseudo);
      return { game: gameOf(row), voters, mine: voters.some((w) => w.userId === me) };
    });
    const open = v.closed_at === null;
    const mine = v.created_by === me;
    const taken = new Set(options.map((o) => o.game.id));
    return {
      id: v.id, by: who(v.created_by), mine, open, createdAt: v.created_at, members, options,
      winner: v.winner_game_id ? gameById(db, v.winner_game_id) : null,
      canAdd: open && mine ? commonGames(members.map((x) => x.userId)).filter((x) => !taken.has(x.id)).slice(0, 80) : [],
    };
  }

  /** Le vote, seulement pour qui y participe. */
  function mineOf(c: Context): VoteRow | null {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id)) return null;
    const v = db.prepare('SELECT v.* FROM votes v JOIN vote_members m ON m.vote_id = v.id WHERE v.id = ? AND m.user_id = ?').get(id, viewerOf(c).userId) as unknown as VoteRow | undefined;
    return v ?? null;
  }

  /** Clôt le vote : le jeu le plus approuvé gagne ; à égalité, le sort choisit entre les premiers. */
  function close(v: VoteRow, closer: number | null): void {
    const tally = db.prepare('SELECT o.game_id, (SELECT COUNT(*) FROM vote_ballots b WHERE b.vote_id = o.vote_id AND b.game_id = o.game_id) AS n FROM vote_options o WHERE o.vote_id = ? ORDER BY o.game_id').all(v.id) as { game_id: number; n: number }[];
    const best = Math.max(...tally.map((t) => t.n));
    const top = tally.filter((t) => t.n === best);
    const winner = top[Math.min(top.length - 1, Math.floor(random() * top.length))].game_id;
    db.prepare('UPDATE votes SET closed_at = ?, winner_game_id = ? WHERE id = ?').run(now(), winner, v.id);
    v.closed_at = now();
    v.winner_game_id = winner;
    const game = gameById(db, winner)?.name;
    for (const u of memberIds(v.id)) if (u !== closer) notify(ctx, u, 'vote_result', String(v.id), { game });
  }

  app.get('/api/votes', async (c) => {
    const rows = db.prepare('SELECT v.* FROM votes v JOIN vote_members m ON m.vote_id = v.id WHERE m.user_id = ? AND (v.closed_at IS NULL OR v.closed_at > ?) ORDER BY v.closed_at IS NOT NULL, v.created_at DESC, v.id DESC')
      .all(viewerOf(c).userId, now() - KEEP_CLOSED) as unknown as VoteRow[];
    return c.json(await Promise.all(rows.map((v) => view(c, v))));
  });

  app.post('/api/votes', async (c) => {
    const me = viewerOf(c);
    const g = await ctx.group(c);
    if (!g) return fail(c, 503, 'membres_indisponibles', m('La liste des membres est indisponible pour le moment.', 'The member list is unavailable right now.'));
    const raw = (await body(c)).members;
    const others = [...new Set(Array.isArray(raw) ? raw.filter((x): x is number => Number.isInteger(x) && x !== me.userId) : [])];
    if (!others.length || others.length > MAX_MEMBERS || others.some((id) => !g.has(id))) return fail(c, 400, 'membres_invalides', m('Choisis au moins une personne du groupe.', 'Pick at least one person from the group.'));
    const running = db.prepare('SELECT id FROM votes WHERE created_by = ? AND closed_at IS NULL').get(me.userId) as { id: number } | undefined;
    if (running) return c.json({ error: 'vote_en_cours', message: m('Tu as déjà un vote en cours.', 'You already have a vote running.')[/^\s*en\b/i.test(c.req.header('accept-language') ?? '') ? 'en' : 'fr'], id: running.id }, 409);
    const everyone = [me.userId, ...others];
    const common = commonGames(everyone);
    if (common.length < MIN_OPTIONS) return fail(c, 409, 'pas_assez_de_jeux', m('Il faut au moins deux jeux que tout le monde a.', 'You need at least two games everyone owns.'));
    // De préférence des jeux qui se jouent à plusieurs, tirés au hasard pour ne pas proposer toujours les mêmes.
    const together = common.filter((x) => x.modes.some((mode) => mode !== 'Single player'));
    const pool = together.length >= MIN_OPTIONS ? together : common;
    const picked: Game[] = [];
    while (picked.length < SUGGESTED && pool.length) picked.push(...pool.splice(Math.min(pool.length - 1, Math.floor(random() * pool.length)), 1));
    const id = Number(db.prepare('INSERT INTO votes (created_by, created_at) VALUES (?, ?)').run(me.userId, now()).lastInsertRowid);
    for (const u of everyone) db.prepare('INSERT INTO vote_members (vote_id, user_id) VALUES (?, ?)').run(id, u);
    for (const p of picked) db.prepare('INSERT INTO vote_options (vote_id, game_id) VALUES (?, ?)').run(id, p.id);
    for (const u of others) notify(ctx, u, 'vote', String(id), { by: me.pseudo });
    return c.json(await view(c, db.prepare('SELECT * FROM votes WHERE id = ?').get(id) as unknown as VoteRow));
  });

  app.get('/api/votes/:id', async (c) => {
    const v = mineOf(c);
    return v ? c.json(await view(c, v)) : fail(c, 404, 'vote_inconnu');
  });

  app.put('/api/votes/:id/ballot', async (c) => {
    const v = mineOf(c);
    if (!v) return fail(c, 404, 'vote_inconnu');
    if (v.closed_at !== null) return fail(c, 409, 'vote_clos', m('Ce vote est clos.', 'This vote is closed.'));
    const me = viewerOf(c).userId;
    const raw = (await body(c)).games;
    const options = new Set((db.prepare('SELECT game_id FROM vote_options WHERE vote_id = ?').all(v.id) as { game_id: number }[]).map((r) => r.game_id));
    const chosen = [...new Set(Array.isArray(raw) ? raw.filter((x): x is number => Number.isInteger(x) && options.has(x)) : [])];
    db.prepare('DELETE FROM vote_ballots WHERE vote_id = ? AND user_id = ?').run(v.id, me);
    for (const gameId of chosen) db.prepare('INSERT INTO vote_ballots (vote_id, user_id, game_id) VALUES (?, ?, ?)').run(v.id, me, gameId);
    db.prepare('UPDATE vote_members SET voted_at = ? WHERE vote_id = ? AND user_id = ?').run(now(), v.id, me);
    const waiting = db.prepare('SELECT COUNT(*) AS n FROM vote_members WHERE vote_id = ? AND voted_at IS NULL').get(v.id) as { n: number };
    if (!waiting.n) close(v, me);
    return c.json(await view(c, v));
  });

  /** Changer les jeux proposés : seulement celui qui a lancé le vote, tant qu'il est ouvert. */
  function editable(c: Context): VoteRow | Response {
    const v = mineOf(c);
    if (!v) return fail(c, 404, 'vote_inconnu');
    if (v.created_by !== viewerOf(c).userId) return fail(c, 403, 'pas_ton_vote', m('Seule la personne qui a lancé le vote peut faire ça.', 'Only the person who started the vote can do that.'));
    if (v.closed_at !== null) return fail(c, 409, 'vote_clos', m('Ce vote est clos.', 'This vote is closed.'));
    return v;
  }
  const count = (voteId: number) => (db.prepare('SELECT COUNT(*) AS n FROM vote_options WHERE vote_id = ?').get(voteId) as { n: number }).n;

  app.put('/api/votes/:id/options/:gameId', async (c) => {
    const v = editable(c);
    if (v instanceof Response) return v;
    const gameId = Number(c.req.param('gameId'));
    if (!commonGames(memberIds(v.id)).some((x) => x.id === gameId)) return fail(c, 400, 'jeu_pas_en_commun', m('Tout le monde n’a pas ce jeu.', 'Not everyone owns this game.'));
    if (count(v.id) >= MAX_OPTIONS) return fail(c, 409, 'trop_de_jeux', m('Huit jeux au plus.', 'Eight games at most.'));
    db.prepare('INSERT OR IGNORE INTO vote_options (vote_id, game_id) VALUES (?, ?)').run(v.id, gameId);
    return c.json(await view(c, v));
  });

  app.delete('/api/votes/:id/options/:gameId', async (c) => {
    const v = editable(c);
    if (v instanceof Response) return v;
    if (count(v.id) <= MIN_OPTIONS) return fail(c, 409, 'pas_assez_de_jeux', m('Il faut au moins deux jeux.', 'You need at least two games.'));
    const gameId = Number(c.req.param('gameId'));
    db.prepare('DELETE FROM vote_options WHERE vote_id = ? AND game_id = ?').run(v.id, gameId);
    db.prepare('DELETE FROM vote_ballots WHERE vote_id = ? AND game_id = ?').run(v.id, gameId);
    return c.json(await view(c, v));
  });

  app.post('/api/votes/:id/close', async (c) => {
    const v = editable(c);
    if (v instanceof Response) return v;
    close(v, viewerOf(c).userId);
    return c.json(await view(c, v));
  });

  app.delete('/api/votes/:id', (c) => {
    const v = mineOf(c);
    if (!v) return fail(c, 404, 'vote_inconnu');
    if (v.created_by !== viewerOf(c).userId) return fail(c, 403, 'pas_ton_vote');
    db.prepare("DELETE FROM notifications WHERE kind IN ('vote', 'vote_result') AND value = ?").run(String(v.id));
    db.prepare('DELETE FROM votes WHERE id = ?').run(v.id);
    return c.json({ ok: true });
  });
}
