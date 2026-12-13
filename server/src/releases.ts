import type { DatabaseSync } from 'node:sqlite';
import type { Ctx } from './app.ts';
import { upsertGame } from './games.ts';
import { notify } from './notifications.ts';
import type { Igdb } from './types.ts';

const DAY = 86_400_000;
/** A release is still announced this long after its day, for a server that was down on the day itself. */
const LATE = 3 * DAY;

/**
 * Reads again, from the game database, the wished games that are not out yet (or have no date yet):
 * release dates move. Returns the number of games read again. An outage breaks nothing.
 */
export async function refreshReleaseDates(db: DatabaseSync, igdb: Igdb | undefined, now: number): Promise<number> {
  if (!igdb) return 0;
  const rows = db.prepare('SELECT DISTINCT g.igdb_id FROM wishes w JOIN games g ON g.id = w.game_id WHERE g.igdb_id IS NOT NULL AND (g.release_date IS NULL OR g.release_date > ?) LIMIT 500').all(now - DAY) as { igdb_id: number }[];
  if (!rows.length) return 0;
  try {
    const games = await igdb.byIds(rows.map((r) => r.igdb_id));
    for (const { platformHints: _hints, ...game } of games) upsertGame(db, game, now);
    return games.length;
  } catch {
    return 0;
  }
}

/**
 * Tells each member, on the day, that a game of their wishlist is out. Only for a game wished before its release:
 * wishing a game that is already out announces nothing. Said once per game (see `notify`).
 */
export function announceReleases(ctx: Ctx, onlyUser?: number): void {
  const now = ctx.now();
  const rows = ctx.db.prepare(`SELECT w.user_id, g.id, g.name FROM wishes w JOIN games g ON g.id = w.game_id
    WHERE g.release_date IS NOT NULL AND g.release_date <= ? AND g.release_date > ? AND w.created_at < g.release_date${onlyUser === undefined ? '' : ' AND w.user_id = ?'}
    ORDER BY g.release_date, g.id`).all(...(onlyUser === undefined ? [now, now - LATE] : [now, now - LATE, onlyUser])) as { user_id: number; id: number; name: string }[];
  for (const r of rows) notify(ctx, r.user_id, 'release', String(r.id), { game: r.name });
}
