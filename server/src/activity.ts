import type { DatabaseSync } from 'node:sqlite';
import type { ActivityKind } from './types.ts';

const HOUR = 3_600_000;

/**
 * Note un geste d'un membre pour le fil d'activité des autres.
 * Le même geste refait dans l'heure sur le même jeu remplace le précédent : on ne garde pas chaque essai de note.
 */
export function logActivity(db: DatabaseSync, userId: number, gameId: number, kind: ActivityKind, value: string | null, at: number): void {
  db.prepare('DELETE FROM activity WHERE user_id = ? AND game_id = ? AND kind = ? AND at > ?').run(userId, gameId, kind, at - HOUR);
  db.prepare('INSERT INTO activity (user_id, game_id, kind, value, at) VALUES (?, ?, ?, ?, ?)').run(userId, gameId, kind, value, at);
}

/** Retire des lignes du fil : une sorte de geste, ou tout ce qui concerne ce jeu. */
export function forgetActivity(db: DatabaseSync, userId: number, gameId: number, kind?: ActivityKind): void {
  if (kind) db.prepare('DELETE FROM activity WHERE user_id = ? AND game_id = ? AND kind = ?').run(userId, gameId, kind);
  else db.prepare('DELETE FROM activity WHERE user_id = ? AND game_id = ?').run(userId, gameId);
}
