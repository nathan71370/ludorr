import { serve } from '@hono/node-server';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOidcAuth, readConfig, type OidcAuth } from 'oidc-app-auth';
import { createApp, ctxOf, type AuthMode } from './app.ts';
import { announceRecaps } from './notifications.ts';
import { webPushSender } from './push.ts';
import { announceReleases, refreshReleaseDates } from './releases.ts';
import { parseDevUser } from './auth.ts';
import { openDb } from './db.ts';
import { mergeGuessedDuplicates } from './sync.ts';
import { createEpic } from './epic.ts';
import { createNintendo } from './nintendo.ts';
import { createPsn } from './psn.ts';
import { createQuest, QUEST_DOC_IDS } from './quest.ts';
import { createXbox } from './xbox.ts';
import { createIgdb } from './igdb.ts';
import { createLocalAuth, soloAuth } from './local.ts';
import { authModeFrom } from './mode.ts';
import { createOidcIdentities, oidcMembers, oidcResolver } from './oidc.ts';
import { createSteam } from './steam.ts';

const env = (k: string) => process.env[k]?.trim() || undefined;
const port = Number(process.env.PORT ?? 3000);
const here = fileURLToPath(new URL('.', import.meta.url));
const dataDir = process.env.DATA_DIR ?? join(here, '..', '..', 'data');
const staticDir = process.env.STATIC_DIR ?? join(here, '..', '..', 'client', 'dist');

// Where accounts come from. Without AUTH_MODE: an OpenID Connect provider when OIDC_ISSUER is set, else Ludorr's own accounts.
let authMode: AuthMode;
try {
  authMode = authModeFrom(process.env);
} catch (err) {
  console.error(`${(err as Error).message}\nStopping.`);
  process.exit(1);
}
// DEV_USER=1:Camille:admin stands in for the provider outside production: no sign-in, nothing to configure.
const devUser = authMode === 'oidc' && process.env.NODE_ENV !== 'production' && parseDevUser(process.env.DEV_USER) ? process.env.DEV_USER : undefined;
let oidc: OidcAuth | undefined;
if (authMode === 'oidc' && !devUser) {
  try {
    // Throws, naming what is missing, when the mode is half configured.
    oidc = createOidcAuth({ config: readConfig(), appName: 'Ludorr' });
  } catch (err) {
    console.error(`AUTH_MODE=oidc: ${(err as Error).message}\nStopping.`);
    process.exit(1);
  }
}

// The home button of the header leaves for this address (a start page listing the apps); none without it.
const homeHref = env('HOME_URL');
if (homeHref && !/^https?:\/\//.test(homeHref)) {
  console.error(`HOME_URL=${homeHref} is not an http(s) address.\nStopping.`);
  process.exit(1);
}

const db = openDb(join(dataDir, 'ludorr.db'));
// Répare les doublons Steam/Epic créés avant que les synchros ne les fusionnent elles-mêmes.
for (const { user_id } of db.prepare('SELECT DISTINCT user_id FROM entries').all() as { user_id: number }[]) {
  const n = mergeGuessedDuplicates(db, user_id);
  if (n) console.log(`[ludorr] ${n} fiche(s) en double fusionnée(s) pour le membre ${user_id}`);
}
const igdbId = env('IGDB_CLIENT_ID'), igdbSecret = env('IGDB_CLIENT_SECRET');
const igdb = igdbId && igdbSecret ? createIgdb({ clientId: igdbId, clientSecret: igdbSecret }) : undefined;
const local = authMode === 'local' ? createLocalAuth({ db }) : undefined;
// The people the provider vouches for, each linked to a local id (see oidc.ts).
const identities = authMode === 'oidc' ? createOidcIdentities({ db, issuer: oidc?.config.issuer ?? 'dev' }) : undefined;
const solo = authMode === 'none' ? soloAuth(env('LUDORR_USER') ?? 'Moi') : undefined;
const app = createApp({
  db,
  accounts: {
    psn: createPsn(),
    nintendo: createNintendo(),
    quest: createQuest({ docIds: env('QUEST_DOC_IDS')?.split(',').map((s) => s.trim()).filter(Boolean) ?? QUEST_DOC_IDS }),
    xbox: createXbox(),
  },
  igdb,
  // LLM_API_KEY is no longer shared: each member sets their own key. An old one goes to the first administrator, once.
  legacyLlm: env('LLM_API_KEY') ? { apiKey: env('LLM_API_KEY')!, provider: env('LLM_PROVIDER'), baseUrl: env('LLM_BASE_URL'), model: env('LLM_MODEL') } : undefined,
  // Sans SECRET_KEY, pas de quoi chiffrer les jetons : Epic et les comptes de console restent éteints.
  epic: createEpic(),
  secretKey: env('SECRET_KEY'),
  push: webPushSender,
  steam: env('STEAM_API_KEY') ? createSteam({ apiKey: env('STEAM_API_KEY')! }) : undefined,
  staticDir,
  authMode,
  local,
  auth: local?.resolver ?? solo?.resolver ?? oidcResolver({ auth: oidc!, identities: identities!, devUser }),
  members: local?.members ?? solo?.members ?? oidcMembers({ identities: identities!, devMembers: process.env.DEV_MEMBERS }),
  authRoutes: oidc ? (request) => oidc.handle(request) : undefined,
  publicOrigin: env('PUBLIC_ORIGIN') ?? oidc?.config.appUrl,
  logoutHref: oidc ? '/auth/logout' : null,
  accountHref: oidc ? oidc.accountPath() : null,
  homeHref,
});

// Le bilan de l'année s'annonce tout seul début décembre, y compris à qui n'ouvre pas l'app.
const recaps = () => { try { announceRecaps(ctxOf(app)); } catch (err) { console.error('[ludorr] annonce du bilan :', err); } };
setTimeout(recaps, 60_000).unref();
setInterval(recaps, 6 * 3_600_000).unref();

// A wished game that comes out is announced on the day. Release dates move: they are read again twice a day.
const releases = () => { try { announceReleases(ctxOf(app)); } catch (err) { console.error('[ludorr] release announcements:', err); } };
const releaseDates = () => void refreshReleaseDates(db, igdb, Date.now()).then(releases, (err) => console.error('[ludorr] release dates:', err));
setTimeout(releaseDates, 90_000).unref();
setInterval(releaseDates, 12 * 3_600_000).unref();
setInterval(releases, 3_600_000).unref();

serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`Ludorr écoute sur http://0.0.0.0:${info.port} (statique: ${staticDir}, data: ${dataDir}, connexion: ${authMode}${devUser ? `, DEV_USER=${devUser}` : ''})`);
});
