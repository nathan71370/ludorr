import type { Hono } from 'hono';
import { body, fail, type Ctx } from './app.ts';
import { viewerOf } from './auth.ts';
import { langOf, m, type Lang } from './i18n.ts';
import { vapidKeys, type PushSub } from './push.ts';
import { announceReleases } from './releases.ts';
import type { Notice } from './types.ts';

type Row = { id: number; kind: Notice['kind']; value: string; data: string | null; created_at: number; read_at: number | null };
type Data = NonNullable<Notice['data']>;

/** Le texte d'une alerte sur le téléphone, et la page qu'elle ouvre. */
function alertOf(kind: Notice['kind'], value: string, data: Data, lang: Lang): { title: string; body: string; url: string } {
  const say = (msg: { fr: string; en: string }) => msg[lang];
  switch (kind) {
    case 'recap':
      return { title: say(m(`Ton bilan ${value} est prêt`, `Your ${value} year in review is ready`)), body: say(m('Tes jeux de l’année, tes meilleures notes, le préféré du groupe.', 'Your games of the year, your best scores, the group’s favourite.')), url: `/#/bilan/${value}` };
    case 'vote':
      return { title: say(m(`${data.by ?? 'Quelqu’un'} lance un vote`, `${data.by ?? 'Someone'} started a vote`)), body: say(m('Choisis à quoi on joue.', 'Pick what we play.')), url: `/#/vote/${value}` };
    case 'vote_result':
      return { title: say(m(`On joue à ${data.game ?? '…'}`, `We’re playing ${data.game ?? '…'}`)), body: say(m('Le vote est clos.', 'The vote is closed.')), url: `/#/vote/${value}` };
    case 'release':
      return { title: say(m(`${data.game ?? 'Un jeu'} est sorti`, `${data.game ?? 'A game'} is out`)), body: say(m('Il est dans tes envies.', 'It’s on your wishlist.')), url: '/#/envies' };
  }
}

/**
 * Dit quelque chose à un membre : une ligne sous la cloche, et une alerte sur ses appareils abonnés.
 * Le même sujet (sorte + valeur) n'est dit qu'une fois. L'envoi des alertes ne bloque pas l'appelant.
 */
export function notify(ctx: Ctx, userId: number, kind: Notice['kind'], value: string, data: Data = {}): void {
  const { db } = ctx;
  const res = db.prepare('INSERT OR IGNORE INTO notifications (user_id, kind, value, data, created_at) VALUES (?, ?, ?, ?, ?)').run(userId, kind, value, JSON.stringify(data), ctx.now());
  if (!res.changes || !ctx.push) return;
  const subs = db.prepare('SELECT endpoint, p256dh, auth, lang FROM push_subs WHERE user_id = ?').all(userId) as unknown as (PushSub & { lang: Lang })[];
  if (!subs.length) return;
  const vapid = { ...vapidKeys(db, ctx.secretKey), subject: ctx.publicOrigin?.startsWith('https://') ? ctx.publicOrigin : 'mailto:ludorr@localhost.invalid' };
  for (const s of subs) {
    void ctx.push(s, JSON.stringify(alertOf(kind, value, data, s.lang === 'en' ? 'en' : 'fr')), vapid).then(
      (r) => { if (r === 'gone') db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(s.endpoint); },
      (err) => console.error('[ludorr] alerte non envoyée :', (err as Error).message),
    );
  }
}

/** Le bilan de l'année s'annonce à partir du 1er décembre, à qui a au moins un jeu. */
export function announceRecaps(ctx: Ctx, onlyUser?: number): void {
  const d = new Date(ctx.now());
  if (d.getUTCMonth() !== 11) return;
  const users = onlyUser !== undefined
    ? (ctx.db.prepare('SELECT 1 FROM entries WHERE user_id = ? LIMIT 1').get(onlyUser) ? [onlyUser] : [])
    : (ctx.db.prepare('SELECT DISTINCT user_id FROM entries').all() as { user_id: number }[]).map((r) => r.user_id);
  for (const u of users) notify(ctx, u, 'recap', String(d.getUTCFullYear()));
}

export function registerNotifications(app: Hono, ctx: Ctx): void {
  const { db, now } = ctx;

  app.get('/api/notifications', (c) => {
    const me = viewerOf(c).userId;
    announceRecaps(ctx, me);
    announceReleases(ctx, me);
    const rows = db.prepare('SELECT id, kind, value, data, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30').all(me) as unknown as Row[];
    return c.json(rows.map((r): Notice => ({ id: r.id, kind: r.kind, value: r.value, data: r.data ? (JSON.parse(r.data) as Data) : {}, createdAt: r.created_at, read: r.read_at !== null })));
  });

  app.post('/api/notifications/read', (c) => {
    db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(now(), viewerOf(c).userId);
    return c.json({ ok: true });
  });

  // ---- alertes sur le téléphone ----

  app.get('/api/push/key', (c) => c.json({ publicKey: vapidKeys(db, ctx.secretKey).publicKey }));

  app.post('/api/push/subscribe', async (c) => {
    const b = await body(c);
    const keys = (b.keys && typeof b.keys === 'object' ? b.keys : {}) as Record<string, unknown>;
    const ok = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
    if (!ok(b.endpoint, 1000) || !b.endpoint.startsWith('https://') || !ok(keys.p256dh, 200) || !ok(keys.auth, 100)) return fail(c, 400, 'abonnement_invalide');
    vapidKeys(db, ctx.secretKey);
    db.prepare('INSERT INTO push_subs (user_id, endpoint, p256dh, auth, lang, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang')
      .run(viewerOf(c).userId, b.endpoint, keys.p256dh, keys.auth, langOf(c), now());
    return c.json({ ok: true });
  });

  app.post('/api/push/unsubscribe', async (c) => {
    const b = await body(c);
    db.prepare('DELETE FROM push_subs WHERE user_id = ? AND endpoint = ?').run(viewerOf(c).userId, typeof b.endpoint === 'string' ? b.endpoint : '');
    return c.json({ ok: true });
  });
}
