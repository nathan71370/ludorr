import { serve } from '@hono/node-server';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, ctxOf, type AuthMode } from './app.ts';
import { announceRecaps } from './notifications.ts';
import { webPushSender } from './push.ts';
import { publicLogoutUrl, ssoResolver } from './auth.ts';
import { openDb } from './db.ts';
import { mergeGuessedDuplicates } from './sync.ts';
import { createEpic } from './epic.ts';
import { createNintendo } from './nintendo.ts';
import { createPsn } from './psn.ts';
import { createQuest, QUEST_DOC_IDS } from './quest.ts';
import { createXbox } from './xbox.ts';
import { createIgdb } from './igdb.ts';
import { createAnthropicInterpreter, providerOf } from './anthropic.ts';
import { createLlmInterpreter } from './interpret.ts';
import { createLocalAuth, soloAuth } from './local.ts';
import { ssoMembers } from './members.ts';
import { createSteam } from './steam.ts';

const env = (k: string) => process.env[k]?.trim() || undefined;
const port = Number(process.env.PORT ?? 3000);
const here = fileURLToPath(new URL('.', import.meta.url));
const dataDir = process.env.DATA_DIR ?? join(here, '..', '..', 'data');
const staticDir = process.env.STATIC_DIR ?? join(here, '..', '..', 'client', 'dist');
const appSlug = env('AUTH_APP_SLUG') ?? 'ludorr';
const devUser = process.env.NODE_ENV !== 'production' ? process.env.DEV_USER : undefined;

// D'où viennent les comptes. Sans réglage : limperiam-auth si son adresse est donnée, sinon les comptes de Ludorr.
const asked = env('AUTH_MODE');
if (asked && asked !== 'sso' && asked !== 'local' && asked !== 'none') {
  console.error(`AUTH_MODE=${asked} inconnu : local, none ou sso. Arrêt.`);
  process.exit(1);
}
const authMode: AuthMode = (asked as AuthMode | undefined) ?? (process.env.AUTH_INTERNAL_URL || devUser ? 'sso' : 'local');
if (authMode === 'sso' && !devUser && !process.env.AUTH_INTERNAL_URL) {
  console.error('AUTH_MODE=sso demande AUTH_INTERNAL_URL (ou DEV_USER=1:Camille:admin hors production). Arrêt.');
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
const llmKey = env('LLM_API_KEY');
// Une seule clé : « compatible OpenAI » (Groq par défaut) ou Anthropic, reconnue à son préfixe ou dite par LLM_PROVIDER.
const llmProvider = llmKey ? providerOf(llmKey, env('LLM_PROVIDER')) : undefined;
const interpreter = !llmKey
  ? undefined
  : llmProvider === 'anthropic'
    ? createAnthropicInterpreter({ apiKey: llmKey, model: env('LLM_MODEL') ?? 'claude-opus-5-5' })
    : createLlmInterpreter({ baseUrl: env('LLM_BASE_URL') ?? 'https://api.groq.com/openai/v1', apiKey: llmKey, model: env('LLM_MODEL') ?? 'openai/gpt-oss-20b' });
const local = authMode === 'local' ? createLocalAuth({ db }) : undefined;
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
  interpreter,
  // Sans SECRET_KEY, pas de quoi chiffrer les jetons : Epic et les comptes de console restent éteints.
  epic: createEpic(),
  secretKey: env('SECRET_KEY'),
  push: webPushSender,
  steam: env('STEAM_API_KEY') ? createSteam({ apiKey: env('STEAM_API_KEY')! }) : undefined,
  staticDir,
  authMode,
  local,
  auth: local?.resolver ?? solo?.resolver ?? ssoResolver({ appSlug, devUser }),
  members: local?.members ?? solo?.members ?? ssoMembers({ appSlug, devMembers: process.env.DEV_MEMBERS }),
  publicOrigin: process.env.PUBLIC_ORIGIN,
  logoutHref: authMode !== 'sso' || devUser ? null : publicLogoutUrl(),
});

// Le bilan de l'année s'annonce tout seul début décembre, y compris à qui n'ouvre pas l'app.
const recaps = () => { try { announceRecaps(ctxOf(app)); } catch (err) { console.error('[ludorr] annonce du bilan :', err); } };
setTimeout(recaps, 60_000).unref();
setInterval(recaps, 6 * 3_600_000).unref();

serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`Ludorr écoute sur http://0.0.0.0:${info.port} (statique: ${staticDir}, data: ${dataDir}, connexion: ${authMode}${authMode === 'sso' && devUser ? `, DEV_USER=${devUser}` : ''}, IA: ${llmProvider ?? 'non'})`);
});
