import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountAuthError, AccountUnavailableError } from './accounts.ts';
import { createQuest, parseMetaToken } from './quest.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const TOKEN = 'OC' + 'a1B2'.repeat(20);
/** Faux Meta : une réponse par identifiant de requête enregistrée (doc_id). */
function meta(byDoc: Record<string, () => Response>) {
  const docs: string[] = [];
  const bodies: URLSearchParams[] = [];
  const f = (async (_url: string | URL, init: RequestInit = {}) => {
    const b = new URLSearchParams(String(init.body));
    bodies.push(b);
    docs.push(b.get('doc_id')!);
    return (byDoc[b.get('doc_id')!] ?? (() => json({ errors: [{ message: 'doc inconnu' }] })))();
  }) as typeof fetch;
  return { f, docs, bodies };
}
const edges = (items: object[]) => json({ data: { viewer: { user: { active_android_entitlements: { edges: items.map((item) => ({ node: { item } })) } } } } });

test('parseMetaToken accepte le jeton seul, un cookie, ou une commande cURL copiée', () => {
  assert.equal(parseMetaToken(` ${TOKEN} `), TOKEN);
  assert.equal(parseMetaToken(`oc_ac_at=${TOKEN}; autre=1`), TOKEN);
  assert.equal(parseMetaToken(`curl 'https://secure.oculus.com/my/profile/' -H 'cookie: a=b; oc_ac_at=${TOKEN}; c=d'`), TOKEN);
  assert.equal(parseMetaToken('bonjour'), null);
  assert.equal(parseMetaToken(''), null);
});

test('jeux du compte : ceux du Quest seulement, sans temps de jeu (Meta ne le donne pas)', async () => {
  const { f, bodies } = meta({ '29383114651302983': () => edges([
    { id: '1', display_name: 'Beat Saber', platform: 'ANDROID_6DOF' },
    { id: '2', display_name: 'Vieux jeu Go', platform: 'ANDROID' },
    { id: '3', displayName: 'Walkabout Mini Golf', platform: 'ANDROID_6DOF' },
  ]) });
  const { games, secret } = await createQuest({ fetch: f }).played(TOKEN);
  assert.equal(secret, TOKEN);
  assert.equal(bodies[0].get('access_token'), TOKEN);
  assert.deepEqual(games, [
    { externalId: '1', title: 'Beat Saber', platform: 'quest', playtimeMinutes: null, lastPlayedAt: null, played: false },
    { externalId: '3', title: 'Walkabout Mini Golf', platform: 'quest', playtimeMinutes: null, lastPlayedAt: null, played: false },
  ]);
});

test('la première requête ne marche plus : on essaie l’ancienne, sous son autre forme', async () => {
  const { f, docs } = meta({
    '4850747515044496': () => json({ data: { viewer: { user: { active_entitlements: { nodes: [
      { item: { id: '1', display_name: 'Beat Saber', platform: 'ANDROID_6DOF' } },
      { item: { id: '9', display_name: 'Jeu Rift', platform: 'PC' } },
    ] } } } } }),
  });
  assert.deepEqual((await createQuest({ fetch: f }).played(TOKEN)).games.map((g) => g.title), ['Beat Saber']);
  assert.deepEqual(docs, ['29383114651302983', '4850747515044496']);
});

test('relier : le jeton est essayé tout de suite ; refusé (code 190) → AccountAuthError', async () => {
  const ok = meta({ '29383114651302983': () => edges([]) });
  assert.deepEqual(await createQuest({ fetch: ok.f }).connect(`oc_ac_at=${TOKEN}`), { accountId: 'meta', label: 'Compte Meta', secret: TOKEN });
  const refused = (async () => json({ error: { message: 'Malformed access token', type: 'OAuthException', code: 190 } }, 400)) as typeof fetch;
  await assert.rejects(createQuest({ fetch: refused }).connect(TOKEN), AccountAuthError);
  await assert.rejects(createQuest({ fetch: ok.f }).connect('pas un jeton'), AccountAuthError);
});

test('aucune requête ne répond comme prévu, ou Meta injoignable → AccountUnavailableError', async () => {
  await assert.rejects(createQuest({ fetch: meta({}).f }).played(TOKEN), AccountUnavailableError);
  await assert.rejects(createQuest({ fetch: (async () => new Response('<html>', { status: 500 })) as typeof fetch }).played(TOKEN), AccountUnavailableError);
  await assert.rejects(createQuest({ fetch: (async () => { throw new Error('réseau'); }) as typeof fetch }).played(TOKEN), AccountUnavailableError);
});
