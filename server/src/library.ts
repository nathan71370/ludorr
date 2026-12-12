import { m } from './i18n.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { fillTimeToBeatSoon } from './ttb.ts';
import { fillSagasSoon } from './sagas.ts';
import { body, fail, type Ctx } from './app.ts';
import { forgetActivity, logActivity } from './activity.ts';
import { viewerOf } from './auth.ts';
import { launchUrl } from './launch.ts';
import { gameById, gameOf, type GameRow } from './games.ts';
import { canBePhysical, isPlatform, type PlatformId } from './platforms.ts';
import { PROGRESS, type Entry, type Opinion, type Ownership, type Progress, type Source } from './types.ts';

type EntryRow = GameRow & { entry_id: number; rating: number | null; review: string | null; played: number; progress: Progress | null; created_at: number; updated_at: number; rated_at: number | null };
type OwnRow = { entry_id: number; platform: PlatformId; source: Source; external_id: string | null; launch_ref: string | null; still_owned: number; physical: number; playtime_minutes: number | null; last_played_at: number | null };

const ENTRY_COLS = 'e.id AS entry_id, e.rating, e.review, e.played, e.progress, e.created_at, e.updated_at, e.rated_at, g.*';

function ownershipOf(o: OwnRow, gameName: string): Ownership {
  const stillOwned = !!o.still_owned;
  const physical = !!o.physical;
  return {
    platform: o.platform, source: o.source, stillOwned, physical, playtimeMinutes: o.playtime_minutes, lastPlayedAt: o.last_played_at,
    launchUrl: launchUrl({ platform: o.platform, source: o.source, externalId: o.external_id, launchRef: o.launch_ref, stillOwned, physical }, gameName),
  };
}

function entryOf(row: EntryRow, ownerships: Ownership[]): Entry {
  const hasTime = ownerships.some((o) => (o.playtimeMinutes ?? 0) > 0);
  const played = !!row.played || hasTime;
  return {
    id: row.entry_id,
    game: gameOf(row),
    rating: row.rating,
    review: row.review,
    played,
    neverPlayed: !played && row.rating === null && row.review === null,
    progress: row.progress,
    ownerships,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ratedAt: row.rated_at,
  };
}

/** Toute la bibliothèque d'un membre, en deux requêtes quelle que soit sa taille. */
export function libraryOf(db: DatabaseSync, userId: number): Entry[] {
  const rows = db.prepare(`SELECT ${ENTRY_COLS} FROM entries e JOIN games g ON g.id = e.game_id WHERE e.user_id = ? ORDER BY g.name COLLATE NOCASE`).all(userId) as unknown as EntryRow[];
  const owns = db.prepare('SELECT o.* FROM ownerships o JOIN entries e ON e.id = o.entry_id WHERE e.user_id = ? ORDER BY o.id').all(userId) as unknown as OwnRow[];
  const byEntry = new Map<number, OwnRow[]>();
  for (const o of owns) {
    const l = byEntry.get(o.entry_id);
    if (l) l.push(o); else byEntry.set(o.entry_id, [o]);
  }
  return rows.map((r) => entryOf(r, (byEntry.get(r.entry_id) ?? []).map((o) => ownershipOf(o, r.name))));
}

/** Une fiche, seulement si elle appartient à ce membre. */
export function entryFor(db: DatabaseSync, userId: number, entryId: number): Entry | null {
  if (!Number.isInteger(entryId)) return null;
  const row = db.prepare(`SELECT ${ENTRY_COLS} FROM entries e JOIN games g ON g.id = e.game_id WHERE e.id = ? AND e.user_id = ?`).get(entryId, userId) as unknown as EntryRow | undefined;
  if (!row) return null;
  const owns = db.prepare('SELECT * FROM ownerships WHERE entry_id = ? ORDER BY id').all(entryId) as unknown as OwnRow[];
  return entryOf(row, owns.map((o) => ownershipOf(o, row.name)));
}

export type OwnershipInput = { platform: PlatformId; source?: Source; externalId?: string | null; stillOwned?: boolean; physical?: boolean; playtimeMinutes?: number | null; lastPlayedAt?: number | null };

/** Crée la fiche si besoin et renvoie son identifiant. */
export function ensureEntry(db: DatabaseSync, userId: number, gameId: number, now: number): { id: number; created: boolean } {
  const known = db.prepare('SELECT id FROM entries WHERE user_id = ? AND game_id = ?').get(userId, gameId) as { id: number } | undefined;
  if (known) return { id: known.id, created: false };
  const res = db.prepare('INSERT INTO entries (user_id, game_id, created_at, updated_at) VALUES (?, ?, ?, ?)').run(userId, gameId, now, now);
  return { id: Number(res.lastInsertRowid), created: true };
}

/**
 * Ajoute une plateforme à une fiche. Si elle y est déjà, on ne met à jour que ce que la source connaît
 * (temps de jeu, identifiant externe) : les réglages faits à la main ne sont pas écrasés.
 */
export function addOwnership(db: DatabaseSync, entryId: number, o: OwnershipInput): 'added' | 'updated' {
  const known = db.prepare('SELECT id FROM ownerships WHERE entry_id = ? AND platform = ?').get(entryId, o.platform) as { id: number } | undefined;
  if (!known) {
    db.prepare('INSERT INTO ownerships (entry_id, platform, source, external_id, still_owned, physical, playtime_minutes, last_played_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(entryId, o.platform, o.source ?? 'manual', o.externalId ?? null, o.stillOwned === false ? 0 : 1, o.physical && canBePhysical(o.platform) ? 1 : 0, o.playtimeMinutes ?? null, o.lastPlayedAt ?? null);
    return 'added';
  }
  if (o.source && o.source !== 'manual') {
    db.prepare('UPDATE ownerships SET source = ?, external_id = ?, playtime_minutes = COALESCE(?, playtime_minutes), last_played_at = COALESCE(?, last_played_at) WHERE id = ?')
      .run(o.source, o.externalId ?? null, o.playtimeMinutes ?? null, o.lastPlayedAt ?? null, known.id);
  }
  return 'updated';
}

const validRating = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10 && Number.isInteger(v * 2);

export function registerLibrary(app: Hono, ctx: Ctx): void {
  const { db, now } = ctx;
  const mine = (c: Parameters<typeof viewerOf>[0]) => entryFor(db, viewerOf(c).userId, Number(c.req.param('id')));

  app.get('/api/library', async (c) => {
    const user = await ctx.target(c);
    if (user === null) return fail(c, 404, 'membre_inconnu');
    // Les durées pour finir et les sagas se remplissent en tâche de fond, sans faire attendre la page.
    fillTimeToBeatSoon(db, ctx.igdb, now);
    fillSagasSoon(db, ctx.igdb, now);
    return c.json(libraryOf(db, user));
  });

  app.post('/api/entries', async (c) => {
    const b = await body(c);
    const gameId = Number(b.gameId);
    const raw = Array.isArray(b.platforms) ? (b.platforms as Record<string, unknown>[]) : [];
    if (!raw.length || !raw.every((p) => p && isPlatform(p.platform))) return fail(c, 400, 'plateforme_invalide');
    if (!Number.isInteger(gameId) || !gameById(db, gameId)) return fail(c, 404, 'jeu_inconnu');
    const me = viewerOf(c).userId;
    const { id, created } = ensureEntry(db, me, gameId, now());
    if (created) logActivity(db, me, gameId, 'added', null, now());
    // On l'a : ce n'est plus une envie.
    db.prepare('DELETE FROM wishes WHERE user_id = ? AND game_id = ?').run(me, gameId);
    forgetActivity(db, me, gameId, 'wished');
    for (const p of raw) addOwnership(db, id, { platform: p.platform as PlatformId, stillOwned: p.stillOwned !== false, physical: p.physical === true });
    if (b.played === true) db.prepare('UPDATE entries SET played = 1 WHERE id = ?').run(id);
    return c.json(entryFor(db, me, id));
  });

  app.patch('/api/entries/:id', async (c) => {
    const e = mine(c);
    if (!e) return fail(c, 404, 'fiche_inconnue');
    const b = await body(c);
    const t = now();
    const me = viewerOf(c).userId;
    if ('rating' in b) {
      if (b.rating !== null && !validRating(b.rating)) return fail(c, 400, 'note_invalide', m('La note va de 0 à 10, par demi-points.', 'Scores go from 0 to 10, in half points.'));
      db.prepare('UPDATE entries SET rating = ?, rated_at = ?, played = CASE WHEN ? IS NULL THEN played ELSE 1 END WHERE id = ?').run(b.rating, b.rating === null ? null : t, b.rating, e.id);
      if (b.rating === null) forgetActivity(db, me, e.game.id, 'rated'); else logActivity(db, me, e.game.id, 'rated', String(b.rating), t);
    }
    if ('review' in b) {
      if (b.review !== null && typeof b.review !== 'string') return fail(c, 400, 'avis_invalide');
      const review = typeof b.review === 'string' ? b.review.trim().slice(0, 5000) : '';
      db.prepare('UPDATE entries SET review = ?, played = CASE WHEN ? = 1 THEN 1 ELSE played END WHERE id = ?').run(review || null, review ? 1 : 0, e.id);
      if (review) logActivity(db, me, e.game.id, 'reviewed', null, t); else forgetActivity(db, me, e.game.id, 'reviewed');
    }
    if ('played' in b) {
      if (typeof b.played !== 'boolean') return fail(c, 400, 'joue_invalide');
      // Dire qu'on n'y a pas joué efface « en cours », « terminé » ou « abandonné ».
      db.prepare("UPDATE entries SET played = ?, progress = CASE WHEN ? = 0 AND progress != 'backlog' THEN NULL ELSE progress END WHERE id = ?").run(b.played ? 1 : 0, b.played ? 1 : 0, e.id);
    }
    if ('progress' in b) {
      if (b.progress !== null && !PROGRESS.includes(b.progress as Progress)) return fail(c, 400, 'avancement_invalide');
      db.prepare("UPDATE entries SET progress = ?, played = CASE WHEN ? IN ('playing', 'finished', 'retired', 'dropped') THEN 1 ELSE played END WHERE id = ?").run(b.progress as string | null, b.progress as string | null, e.id);
      if (b.progress === null || b.progress === 'retired') forgetActivity(db, me, e.game.id, 'progress'); else logActivity(db, me, e.game.id, 'progress', b.progress as string, t);
    }
    db.prepare('UPDATE entries SET updated_at = ? WHERE id = ?').run(t, e.id);
    return c.json(entryFor(db, viewerOf(c).userId, e.id));
  });

  app.delete('/api/entries/:id', (c) => {
    const e = mine(c);
    if (!e) return fail(c, 404, 'fiche_inconnue');
    // Un jeu importé qu'on supprime ne doit pas revenir à la prochaine synchro.
    db.prepare("INSERT OR IGNORE INTO exclusions (user_id, source, external_id) SELECT ?, source, external_id FROM ownerships WHERE entry_id = ? AND source != 'manual' AND external_id IS NOT NULL").run(viewerOf(c).userId, e.id);
    db.prepare('INSERT OR IGNORE INTO exclusions (user_id, source, external_id) SELECT user_id, source, external_id FROM import_aliases WHERE entry_id = ?').run(e.id);
    db.prepare('DELETE FROM entries WHERE id = ?').run(e.id);
    forgetActivity(db, viewerOf(c).userId, e.game.id);
    return c.json({ ok: true });
  });

  app.put('/api/entries/:id/ownerships/:platform', async (c) => {
    const e = mine(c);
    if (!e) return fail(c, 404, 'fiche_inconnue');
    const platform = c.req.param('platform');
    if (!isPlatform(platform)) return fail(c, 400, 'plateforme_invalide');
    const b = await body(c);
    // un temps saisi à la main : des minutes entières, ou null pour l’effacer (une synchro qui donne un temps le remplace)
    const time = b.playtimeMinutes;
    if (time !== undefined && time !== null && !(typeof time === 'number' && Number.isInteger(time) && time >= 0 && time <= 60 * 100_000)) return fail(c, 400, 'temps_invalide');
    addOwnership(db, e.id, { platform, stillOwned: b.stillOwned !== false, physical: b.physical === true });
    if (time !== undefined) db.prepare('UPDATE ownerships SET playtime_minutes = ? WHERE entry_id = ? AND platform = ?').run(time || null, e.id, platform);
    if (typeof b.stillOwned === 'boolean') db.prepare('UPDATE ownerships SET still_owned = ? WHERE entry_id = ? AND platform = ?').run(b.stillOwned ? 1 : 0, e.id, platform);
    // Un jeu qu’on n’a plus, on y a joué : la case se coche d’elle-même (et se décoche à la main).
    if (b.stillOwned === false) db.prepare('UPDATE entries SET played = 1 WHERE id = ?').run(e.id);
    if (typeof b.physical === 'boolean') db.prepare('UPDATE ownerships SET physical = ? WHERE entry_id = ? AND platform = ?').run(b.physical && canBePhysical(platform) ? 1 : 0, e.id, platform);
    return c.json(entryFor(db, viewerOf(c).userId, e.id));
  });

  app.delete('/api/entries/:id/ownerships/:platform', (c) => {
    const e = mine(c);
    if (!e) return fail(c, 404, 'fiche_inconnue');
    db.prepare("INSERT OR IGNORE INTO exclusions (user_id, source, external_id) SELECT ?, source, external_id FROM ownerships WHERE entry_id = ? AND platform = ? AND source != 'manual' AND external_id IS NOT NULL").run(viewerOf(c).userId, e.id, c.req.param('platform'));
    // Les autres identifiants sous lesquels la source connaît ce jeu partent avec la plateforme.
    const gone = db.prepare("SELECT source FROM ownerships WHERE entry_id = ? AND platform = ? AND source != 'manual'").get(e.id, c.req.param('platform')) as { source: string } | undefined;
    if (gone) {
      db.prepare('INSERT OR IGNORE INTO exclusions (user_id, source, external_id) SELECT user_id, source, external_id FROM import_aliases WHERE entry_id = ? AND source = ?').run(e.id, gone.source);
      db.prepare('DELETE FROM import_aliases WHERE entry_id = ? AND source = ?').run(e.id, gone.source);
    }
    db.prepare('DELETE FROM ownerships WHERE entry_id = ? AND platform = ?').run(e.id, c.req.param('platform'));
    return c.json(entryFor(db, viewerOf(c).userId, e.id));
  });

  app.get('/api/games/:id/opinions', async (c) => {
    const me = viewerOf(c).userId;
    const g = await ctx.group(c);
    const rows = db.prepare('SELECT user_id, rating, review FROM entries WHERE game_id = ? AND user_id != ? AND (rating IS NOT NULL OR review IS NOT NULL) ORDER BY rated_at DESC').all(Number(c.req.param('id')), me) as { user_id: number; rating: number | null; review: string | null }[];
    const out: Opinion[] = rows.flatMap((r) => {
      const m = g?.get(r.user_id);
      return m ? [{ userId: r.user_id, pseudo: m.pseudo, rating: r.rating, review: r.review }] : [];
    });
    return c.json(out);
  });
}
