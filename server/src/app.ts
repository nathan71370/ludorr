import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import type { DatabaseSync } from 'node:sqlite';
import { authGuard, viewerOf, type AuthResolver } from './auth.ts';
import { langOf, m, say, type Msg } from './i18n.ts';
import type { LocalAuth } from './local.ts';
import type { Member, MembersResolver } from './members.ts';
import { registerGames } from './games.ts';
import { registerLibrary } from './library.ts';
import { registerPick } from './pick.ts';
import { registerLists } from './lists.ts';
import { registerNotifications } from './notifications.ts';
import type { PushSender } from './push.ts';
import { registerVotes } from './votes.ts';
import { adoptInstanceKey, hasLlmKey, registerLlmKey, type LegacyLlm, type LlmConfig } from './llmkey.ts';
import { mountMcp, registerMcpTokens } from './mcp.ts';
import { registerRecap } from './recap.ts';
import { registerSocial } from './social.ts';
import { registerStats } from './stats.ts';
import { registerSync, type SyncApi } from './sync.ts';
import type { AccountSource } from './accounts.ts';
import type { Epic, Igdb, Interpreter, Me, MemberSummary, Provider, Steam } from './types.ts';

export type AuthMode = 'oidc' | 'local' | 'none';

export interface AppOptions {
  db: DatabaseSync;
  auth: AuthResolver;
  members: MembersResolver;
  staticDir?: string;
  publicOrigin?: string;
  /** same-origin address the sign-out form posts to (`/auth/logout` in `oidc` mode) */
  logoutHref?: string | null;
  /** same-origin address of the link to the provider's account page (`/auth/account` in `oidc` mode) */
  accountHref?: string | null;
  /** where the home button of the header leads (a start page listing the apps); no button without it */
  homeHref?: string | null;
  /** serves the sign-in routes of the `oidc` mode (/auth/*); answers null for any other path */
  authRoutes?: (request: Request) => Promise<Response | null>;
  /** where accounts come from: an OpenID Connect provider, Ludorr itself, or nobody (a single user) */
  authMode?: AuthMode;
  /** les comptes tenus par Ludorr, quand `authMode` vaut `local` */
  local?: LocalAuth;
  now?: () => number;
  /** nombre dans [0, 1[ */
  random?: () => number;
  igdb?: Igdb;
  steam?: Steam;
  epic?: Epic;
  /** comptes de console : PlayStation, Xbox, Nintendo, Meta Quest */
  accounts?: Partial<Record<Provider, AccountSource>>;
  /** builds the interpreter of a member from their stored key; tests pass a fake */
  llmFactory?: (cfg: LlmConfig) => Interpreter;
  /** the instance-wide key of earlier versions, handed once to the first administrator */
  legacyLlm?: LegacyLlm;
  secretKey?: string;
  /** envoi des alertes sur les téléphones ; absent : pas d'alertes, seulement la cloche */
  push?: PushSender;
}

/** Ce que reçoivent les modules de routes. */
export type Ctx = Required<Pick<AppOptions, 'db' | 'now' | 'random'>> & Pick<AppOptions, 'igdb' | 'steam' | 'epic' | 'accounts' | 'llmFactory' | 'legacyLlm' | 'secretKey' | 'push' | 'publicOrigin'> & {
  /** membres de l'app par identifiant ; `null` si le service d'identité ne répond pas */
  group(c: Context): Promise<Map<number, Member> | null>;
  /**
   * Le membre dont on consulte les données (`?user=`), soi par défaut.
   * `null` si ce n'est pas un membre de l'app.
   */
  target(c: Context): Promise<number | null>;
  /** renseigné par le module de synchro */
  sync?: SyncApi;
};

export const fail = (c: Context, status: 400 | 403 | 404 | 409 | 429 | 503, error: string, message?: Msg | string) => c.json({ error, message: message ? say(message, langOf(c)) : error }, status);

export async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const b: unknown = await c.req.json();
    return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function createApp(opts: AppOptions): Hono {
  const { db, auth, members, staticDir, publicOrigin, logoutHref = null, accountHref = null, homeHref = null, authRoutes, authMode = 'oidc', local, now = () => Date.now(), random = Math.random } = opts;
  const app = new Hono();
  app.get('/api/health', (c) => c.json({ ok: true }));

  /** Sert des fichiers de `staticDir` en imposant leur politique de cache. */
  const files = (o: { path?: string }, pick: (path: string) => string | null): MiddlewareHandler => {
    const serve = serveStatic({ root: staticDir!, ...o });
    return async (c, next) => {
      const res = await serve(c, next);
      const out = res ?? c.res;
      const policy = out.ok ? pick(o.path ?? c.req.path) : null;
      if (policy) out.headers.set('Cache-Control', policy);
      return res;
    };
  };
  const isPage = (path: string) => path === '/' || path.endsWith('.html') || !/\.[a-z0-9]+$/i.test(path);
  // Fichiers de la PWA : lisibles sans session, sinon l'installation échoue sur la redirection de connexion.
  if (staticDir) {
    for (const path of ['/manifest.webmanifest', '/sw.js', '/offline.html']) app.use(path, files({}, () => 'no-cache'));
    app.use('/icons/*', serveStatic({ root: staticDir }));
  }

  // Comptes locaux : la page se charge sans session et affiche elle-même la connexion ; seule l'API est gardée.
  if (local) {
    local.publicRoutes(app, { secure: (c) => (publicOrigin ?? '').startsWith('https://') || c.req.header('x-forwarded-proto') === 'https' });
  } else {
    app.get('/api/auth/state', (c) => c.json({ mode: authMode }));
  }
  // The sign-in routes answer before the guard: they are how one gets a session.
  if (authRoutes) app.use('/auth/*', async (c, next) => (await authRoutes(c.req.raw)) ?? next());
  // Le serveur MCP reconnaît le membre à son jeton, pas à sa session : il passe avant la garde.
  mountMcp(app, db, now);
  app.use('*', authGuard({ resolve: auth, pagesPublic: !!local }));
  local?.privateRoutes(app, viewerOf);

  const group: Ctx['group'] = async (c) => {
    const m = await members(c);
    return m ? new Map(m.map((x) => [x.userId, x])) : null;
  };
  const ctx: Ctx = {
    db, now, random,
    igdb: opts.igdb, steam: opts.steam, epic: opts.epic, accounts: opts.accounts, llmFactory: opts.llmFactory, legacyLlm: opts.legacyLlm, secretKey: opts.secretKey, push: opts.push, publicOrigin,
    group,
    async target(c) {
      const me = viewerOf(c).userId;
      const raw = c.req.query('user');
      if (raw === undefined || raw === '') return me;
      const id = Number(raw);
      if (!Number.isInteger(id)) return null;
      if (id === me) return me;
      const g = await group(c);
      return g?.has(id) ? id : null;
    },
  };

  // Un compte de console ne s'importe qu'avec la base de jeux et de quoi chiffrer son jeton.
  const account = (p: Provider) => !!ctx.accounts?.[p] && !!ctx.igdb && !!ctx.secretKey;

  app.get('/api/me', (c) => {
    const v = viewerOf(c);
    adoptInstanceKey(ctx, v);
    const me: Me = {
      userId: v.userId,
      pseudo: v.pseudo,
      isAdmin: v.isAdmin,
      avatarUrl: v.avatarUrl ?? null,
      logoutHref,
      accountHref,
      homeHref,
      authMode,
      features: {
        igdb: !!ctx.igdb, steam: !!ctx.steam && !!ctx.igdb, epic: !!ctx.epic && !!ctx.igdb && !!ctx.secretKey, llm: hasLlmKey(ctx, v.userId), llmKeys: !!ctx.secretKey,
        psn: account('psn'), xbox: account('xbox'), nintendo: account('nintendo'), quest: account('quest'),
      },
      epicLoginUrl: ctx.epic?.loginUrl ?? null,
    };
    return c.json(me);
  });

  // Les membres de l'app, avec la taille de leur bibliothèque.
  app.get('/api/members', async (c) => {
    const g = await group(c);
    if (!g) return fail(c, 503, 'identite_indisponible', m('La liste des membres est indisponible pour le moment.', 'The member list is unavailable right now.'));
    const rows = db.prepare('SELECT user_id AS userId, COUNT(*) AS games, COUNT(rating) AS rated, AVG(rating) AS averageRating FROM entries GROUP BY user_id').all() as { userId: number; games: number; rated: number; averageRating: number | null }[];
    const counts = new Map(rows.map((r) => [r.userId, r]));
    const wishes = new Map((db.prepare('SELECT user_id AS userId, COUNT(*) AS n FROM wishes GROUP BY user_id').all() as { userId: number; n: number }[]).map((r) => [r.userId, r.n]));
    const out: MemberSummary[] = [...g.values()].map((m) => {
      const n = counts.get(m.userId);
      return { userId: m.userId, pseudo: m.pseudo, avatarUrl: m.avatarUrl ?? null, games: n?.games ?? 0, rated: n?.rated ?? 0, averageRating: n?.averageRating ?? null, wishes: wishes.get(m.userId) ?? 0 };
    });
    return c.json(out.sort((a, b) => a.pseudo.localeCompare(b.pseudo, 'fr')));
  });

  for (const register of ROUTES) register(app, ctx);
  CTX.set(app, ctx);

  app.all('/api/*', (c) => c.json({ error: 'introuvable' }, 404));
  if (staticDir) {
    app.use('/assets/*', files({}, () => 'public, max-age=31536000, immutable'));
    app.use('/*', files({}, (path) => (isPage(path) ? 'no-cache' : null)));
    app.get('/*', files({ path: 'index.html' }, () => 'no-cache'));
  }
  return app;
}

/** Modules de routes, ajoutés au fil des fonctions. */
const CTX = new WeakMap<Hono, Ctx>();
/** Le contexte d'une application montée : pour les tâches de fond et les tests. */
export const ctxOf = (app: Hono): Ctx => CTX.get(app)!;

const ROUTES: ((app: Hono, ctx: Ctx) => void)[] = [registerLibrary, registerGames, registerSync, registerStats, registerPick, registerSocial, registerRecap, registerLists, registerNotifications, registerVotes, registerMcpTokens, registerLlmKey];
