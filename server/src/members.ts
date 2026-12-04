import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { AuthUnavailableError, fetchMembers, SESSION_COOKIE } from 'limperiam-auth-client';

export type Member = { userId: number; pseudo: string; avatarPath?: string | null };
/** Les membres du groupe ; `null` quand le service d'identité ne répond pas. */
export type MembersResolver = (c: Context) => Promise<Member[] | null>;

/** `DEV_MEMBERS=1:Camille,2:Bob` — hors production seulement. */
export function parseDevMembers(raw: string): Member[] {
  return raw.split(',').flatMap((part) => {
    const [id, pseudo] = part.trim().split(':');
    const userId = Number(id);
    return id && Number.isInteger(userId) && pseudo ? [{ userId, pseudo }] : [];
  });
}

export interface MembersOptions {
  appSlug: string;
  devMembers?: string;
  nodeEnv?: string;
  authUrl?: string;
  timeoutMs?: number;
}

/** Le groupe = les comptes SSO ayant accès à l'app. */
export function ssoMembers({ appSlug, devMembers, nodeEnv = process.env.NODE_ENV, authUrl, timeoutMs }: MembersOptions): MembersResolver {
  const dev = nodeEnv !== 'production' && devMembers ? parseDevMembers(devMembers) : null;
  return async (c) => {
    if (dev) return dev;
    try {
      const members = await fetchMembers(getCookie(c, SESSION_COOKIE) ?? null, appSlug, { authUrl, timeoutMs });
      return members.map((m) => ({ userId: m.userId, pseudo: m.pseudo, avatarPath: m.avatarPath }));
    } catch (err) {
      if (!(err instanceof AuthUnavailableError)) throw err;
      console.error('[ludorr] /api/members en échec :', err);
      return null;
    }
  };
}
