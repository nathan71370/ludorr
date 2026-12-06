import { generateVAPIDKeys, sendNotification } from 'web-push';
import type { DatabaseSync } from 'node:sqlite';
import { decrypt, encrypt } from './crypto.ts';

export type PushSub = { endpoint: string; p256dh: string; auth: string };
export type Vapid = { publicKey: string; privateKey: string; subject: string };
/** Envoie une alerte à un appareil. « gone » : l'appareil n'est plus abonné, on peut l'oublier. */
export type PushSender = (sub: PushSub, payload: string, vapid: Vapid) => Promise<'ok' | 'gone'>;

export const webPushSender: PushSender = async (sub, payload, vapid) => {
  try {
    await sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { vapidDetails: vapid, TTL: 86_400 });
    return 'ok';
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return 'gone';
    throw err;
  }
};

/**
 * La paire de clés qui signe les alertes. Créée au premier besoin et gardée en base : rien à régler.
 * La clé privée est chiffrée quand l'installation a une SECRET_KEY.
 */
export function vapidKeys(db: DatabaseSync, secretKey?: string): { publicKey: string; privateKey: string } {
  const get = (k: string) => (db.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)?.value;
  const pub = get('vapid_public'), priv = get('vapid_private');
  if (pub && priv) {
    if (!priv.startsWith('enc:')) return { publicKey: pub, privateKey: priv };
    if (secretKey) {
      try { return { publicKey: pub, privateKey: decrypt(priv.slice(4), secretKey) }; } catch { /* clé de chiffrement changée : on repart d'une paire neuve */ }
    }
  }
  const fresh = generateVAPIDKeys();
  const put = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
  put.run('vapid_public', fresh.publicKey);
  put.run('vapid_private', secretKey ? `enc:${encrypt(fresh.privateKey, secretKey)}` : fresh.privateKey);
  // Les abonnements faits avec l'ancienne paire ne valent plus rien.
  db.exec('DELETE FROM push_subs');
  return fresh;
}
