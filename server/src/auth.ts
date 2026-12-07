import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import { langOf, m, say, type Lang } from './i18n.ts';
import { AuthUnavailableError, fetchSession, loginUrl, logoutUrl, SESSION_COOKIE } from 'limperiam-auth-client';

export interface Viewer {
  userId: number;
  pseudo: string;
  isAdmin: boolean;
  avatarPath?: string | null;
}

/**
 * - `ok`          connecté ET l'app est ouverte à l'un de ses groupes (ou admin)
 * - `noAccess`    connecté, sans accès à l'app
 * - `signedOut`   pas de session valide
 * - `unavailable` limperiam-auth ne répond pas : on échoue fermé
 */
export type AuthState =
  | { status: 'ok'; viewer: Viewer }
  | { status: 'noAccess'; pseudo: string }
  | { status: 'signedOut' }
  | { status: 'unavailable' };

export type AuthResolver = (c: Context) => Promise<AuthState>;

/** `DEV_USER=1:Camille:admin` — hors production seulement. */
export function parseDevUser(raw: string | undefined): Viewer | null {
  if (!raw) return null;
  const [id, pseudo, flag] = raw.split(':');
  const userId = Number(id);
  if (!Number.isInteger(userId) || !pseudo) return null;
  return { userId, pseudo, isAdmin: flag === 'admin' };
}

export interface SsoOptions {
  appSlug: string;
  devUser?: string;
  nodeEnv?: string;
}

/** Résout l'état d'authentification depuis le cookie de session limperiam-auth. */
export function ssoResolver({ appSlug, devUser, nodeEnv = process.env.NODE_ENV }: SsoOptions): AuthResolver {
  const dev = nodeEnv !== 'production' ? parseDevUser(devUser) : null;
  return async (c) => {
    if (dev) return { status: 'ok', viewer: dev };
    const token = getCookie(c, SESSION_COOKIE) ?? null;
    let payload;
    try {
      payload = await fetchSession(token);
    } catch (err) {
      if (err instanceof AuthUnavailableError) {
        console.error('[ludorr] limperiam-auth injoignable :', err);
        return { status: 'unavailable' };
      }
      throw err;
    }
    if (!payload) return { status: 'signedOut' };
    if (!payload.isAdmin && !payload.apps.includes(appSlug)) return { status: 'noAccess', pseudo: payload.pseudo };
    return { status: 'ok', viewer: { userId: payload.userId, pseudo: payload.pseudo, isAdmin: payload.isAdmin, avatarPath: payload.avatarPath } };
  };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}

function page(lang: Lang, title: string, body: string): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} — Ludorr</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;color:#e9e6df;text-align:center;background:#121113}main{padding:32px;max-width:420px}h1{font-size:1.6rem;margin:0 0 12px}p{color:#a39f97;line-height:1.5;margin:0}button,a.btn{display:inline-block;margin-top:28px;padding:10px 20px;border:0;border-radius:10px;background:#e9e6df;color:#121113;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}</style></head>
<body><main>${body}</main></body></html>`;
}

export interface GuardOptions {
  resolve: AuthResolver;
  /** `https://jeux.exemple.fr` en prod ; déduit de l'en-tête Host sinon. */
  publicOrigin?: string;
  /** présent uniquement si AUTH_PUBLIC_URL est configurée (pas en mode dev) */
  logoutHref?: string | null;
  /** les pages passent sans session (le client affiche la connexion) ; l'API reste gardée */
  pagesPublic?: boolean;
}

/**
 * Protège tout sauf /api/health. Les pages redirigent vers la connexion ;
 * l'API répond en JSON (401/403/503) avec l'URL de connexion à suivre.
 */
export function authGuard({ resolve, publicOrigin, logoutHref, pagesPublic }: GuardOptions): MiddlewareHandler {
  return async (c, next) => {
    if (c.req.path === '/api/health') return next();
    // Appel interne du serveur MCP, qui a déjà reconnu le membre par son jeton. `env` ne vient jamais d'une requête HTTP.
    const inner = (c.env as { mcpViewer?: Viewer } | undefined)?.mcpViewer;
    if (inner) {
      c.set('viewer' as never, inner as never);
      return next();
    }
    const isApi = c.req.path.startsWith('/api/');
    if (pagesPublic && !isApi) return next();
    const state = await resolve(c);
    const lang = langOf(c);
    if (state.status === 'ok') {
      c.set('viewer' as never, state.viewer as never);
      return next();
    }
    const origin = publicOrigin ?? `https://${c.req.header('host') ?? 'localhost'}`;
    const path = isApi ? '/' : c.req.path;
    const login = pagesPublic ? null : safeLoginUrl(`${origin}${path}`);
    if (state.status === 'signedOut') {
      if (isApi) return c.json({ error: 'non connecté', loginUrl: login }, 401);
      return login ? c.redirect(login, 302) : c.html(page(lang, say(m('Connexion', 'Sign in'), lang), say(m('<h1>Connexion requise</h1><p>Le service de connexion n’est pas configuré (AUTH_PUBLIC_URL).</p>', '<h1>Sign-in required</h1><p>The sign-in service is not configured (AUTH_PUBLIC_URL).</p>'), lang)), 500);
    }
    if (state.status === 'noAccess') {
      if (isApi) return c.json({ error: 'accès refusé' }, 403);
      const logout = logoutHref ? `<form method="post" action="${escapeHtml(logoutHref)}"><button>${say(m('Changer de compte', 'Switch account'), lang)}</button></form>` : '';
      const who = escapeHtml(state.pseudo);
      return c.html(page(lang, say(m('Accès refusé', 'Access denied'), lang), say(m(`<h1>Pas d’accès, ${who}</h1><p>Ton compte n’a pas accès à Ludorr. Demande à l’admin d’ouvrir l’application à ton groupe.</p>`, `<h1>No access, ${who}</h1><p>Your account does not have access to Ludorr. Ask the admin to open the app to your group.</p>`), lang) + logout), 403);
    }
    if (isApi) return c.json({ error: 'service de connexion indisponible' }, 503);
    return c.html(page(lang, say(m('Indisponible', 'Unavailable'), lang), say(m('<h1>Connexion indisponible</h1><p>Le service d’identité ne répond pas. Réessaie dans un instant.</p><a class="btn" href="">Réessayer</a>', '<h1>Sign-in unavailable</h1><p>The identity service is not responding. Try again in a moment.</p><a class="btn" href="">Try again</a>'), lang)), 503);
  };
}

function safeLoginUrl(next: string): string | null {
  try {
    return loginUrl(next);
  } catch {
    return null; // AUTH_PUBLIC_URL manquante
  }
}

export function publicLogoutUrl(): string | null {
  try {
    return logoutUrl();
  } catch {
    return null;
  }
}

export function viewerOf(c: Context): Viewer {
  return c.get('viewer' as never) as Viewer;
}
