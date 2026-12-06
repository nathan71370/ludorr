import type { DatabaseSync } from 'node:sqlite';
import { logActivity } from './activity.ts';

const RECENT = 14 * 86_400_000;

/**
 * Après une synchro : un jeu lancé ces 14 derniers jours passe en « en cours » s'il n'a pas de statut
 * (ou s'il était « à faire »). Un statut posé à la main n'est jamais réécrit, et un lancement déjà pris
 * en compte ne l'est pas deux fois : retirer le statut à la main tient jusqu'à la prochaine partie.
 */
export function autoProgress(db: DatabaseSync, userId: number, now: number): number {
  const rows = db.prepare(`
    SELECT e.id, e.game_id, MAX(o.last_played_at) AS last
    FROM entries e JOIN ownerships o ON o.entry_id = e.id
    WHERE e.user_id = ? AND (e.progress IS NULL OR e.progress = 'backlog')
    GROUP BY e.id
    HAVING last >= ? AND last > COALESCE(e.auto_played_at, 0)
  `).all(userId, now - RECENT) as { id: number; game_id: number; last: number }[];
  for (const r of rows) {
    db.prepare("UPDATE entries SET progress = 'playing', played = 1, auto_played_at = ? WHERE id = ?").run(r.last, r.id);
    logActivity(db, userId, r.game_id, 'progress', 'playing', now);
  }
  return rows.length;
}
