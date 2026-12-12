import type { DatabaseSync } from 'node:sqlite';
import type { Igdb } from './types.ts';

const BATCH = 400;

/**
 * Asks the game database for the series and franchises of the games never asked, by batches.
 * Each game is asked once, whether it has sagas or not. Returns the number of games handled.
 * An outage breaks nothing: the games stay to be asked.
 */
export async function fillSagas(db: DatabaseSync, igdb: Igdb | undefined, now: number): Promise<number> {
  if (!igdb?.sagas) return 0;
  const rows = db.prepare('SELECT igdb_id FROM games WHERE igdb_id IS NOT NULL AND sagas_checked_at IS NULL LIMIT ?').all(BATCH) as { igdb_id: number }[];
  if (!rows.length) return 0;
  const ids = rows.map((r) => r.igdb_id);
  let found: Map<number, string[]>;
  try {
    found = await igdb.sagas(ids);
  } catch {
    return 0;
  }
  const set = db.prepare('UPDATE games SET sagas = ?, sagas_checked_at = ? WHERE igdb_id = ?');
  for (const id of ids) set.run(JSON.stringify(found.get(id) ?? []), now, id);
  return ids.length;
}

let running = false;
/** Starts the fill in the background, one at a time, until nothing is left. */
export function fillSagasSoon(db: DatabaseSync, igdb: Igdb | undefined, now: () => number): void {
  if (running || !igdb?.sagas) return;
  running = true;
  void (async () => {
    try {
      while ((await fillSagas(db, igdb, now())) > 0) { /* next batch */ }
    } finally {
      running = false;
    }
  })();
}
