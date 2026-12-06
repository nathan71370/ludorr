import type { Hono } from 'hono';
import type { Ctx } from './app.ts';
import { viewerOf } from './auth.ts';
import type { Notice } from './types.ts';

type Row = { id: number; kind: Notice['kind']; value: string; created_at: number; read_at: number | null };

export function registerNotifications(app: Hono, ctx: Ctx): void {
  const { db, now } = ctx;

  /** Le bilan de l'année s'annonce à partir du 1er décembre, à qui a au moins un jeu. */
  function announceRecap(userId: number): void {
    const d = new Date(now());
    if (d.getUTCMonth() !== 11) return;
    if (!db.prepare('SELECT 1 FROM entries WHERE user_id = ? LIMIT 1').get(userId)) return;
    db.prepare("INSERT OR IGNORE INTO notifications (user_id, kind, value, created_at) VALUES (?, 'recap', ?, ?)").run(userId, String(d.getUTCFullYear()), now());
  }

  app.get('/api/notifications', (c) => {
    const me = viewerOf(c).userId;
    announceRecap(me);
    const rows = db.prepare('SELECT id, kind, value, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30').all(me) as unknown as Row[];
    return c.json(rows.map((r): Notice => ({ id: r.id, kind: r.kind, value: r.value, createdAt: r.created_at, read: r.read_at !== null })));
  });

  app.post('/api/notifications/read', (c) => {
    db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(now(), viewerOf(c).userId);
    return c.json({ ok: true });
  });
}
