import type { DatabaseSync } from 'node:sqlite';
import type { Igdb } from './types.ts';

const BATCH = 400;

/**
 * Demande à la base de jeux la durée pour finir les jeux qui ne l'ont jamais été, par lots.
 * Chaque jeu n'est demandé qu'une fois, qu'il ait une durée ou non. Renvoie le nombre de jeux traités.
 * Une panne ne casse rien : les jeux restent à demander.
 */
export async function fillTimeToBeat(db: DatabaseSync, igdb: Igdb | undefined, now: number): Promise<number> {
  if (!igdb?.timeToBeat) return 0;
  const rows = db.prepare('SELECT igdb_id FROM games WHERE igdb_id IS NOT NULL AND ttb_checked_at IS NULL LIMIT ?').all(BATCH) as { igdb_id: number }[];
  if (!rows.length) return 0;
  const ids = rows.map((r) => r.igdb_id);
  let found: Map<number, number>;
  try {
    found = await igdb.timeToBeat(ids);
  } catch {
    return 0;
  }
  const set = db.prepare('UPDATE games SET ttb_minutes = ?, ttb_checked_at = ? WHERE igdb_id = ?');
  for (const id of ids) set.run(found.get(id) ?? null, now, id);
  return ids.length;
}

let running = false;
/** Lance le remplissage en tâche de fond, un seul à la fois, jusqu'à ce qu'il ne reste rien. */
export function fillTimeToBeatSoon(db: DatabaseSync, igdb: Igdb | undefined, now: () => number): void {
  if (running || !igdb?.timeToBeat) return;
  running = true;
  void (async () => {
    try {
      while ((await fillTimeToBeat(db, igdb, now())) > 0) { /* lot suivant */ }
    } finally {
      running = false;
    }
  })();
}
