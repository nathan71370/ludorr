// Comptes de console reliés : liaison, synchro, jeton chiffré et renouvelé, retour de la connexion Microsoft.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountAuthError, AccountUnavailableError, type AccountSource, type PlayedGame } from './accounts.ts';
import { upsertGame } from './games.ts';
import { addOwnership, ensureEntry } from './library.ts';
import { mergeGuessedDuplicates } from './sync.ts';
import { rig, type Rig } from './apptest.ts';
import type { Igdb, IgdbGame, Provider } from './types.ts';

const g = (igdbId: number, name: string): IgdbGame => ({ igdbId, name, coverImageId: `co${igdbId}`, releaseDate: null, genres: [], themes: [], modes: [], summary: null, platformHints: [] });
const ASTRO = g(1, 'Astro Bot'), ZELDA = g(2, 'The Legend of Zelda: Breath of the Wild'), BEAT = g(3, 'Beat Saber'), OBSCUR = g(999, 'Obscur Remake');
const igdb: Igdb = {
  search: async (q) => (q === 'Obscur' ? [OBSCUR] : []),
  searchExact: async (t) => [ASTRO, ZELDA, BEAT].filter((x) => x.name.toLowerCase() === t.toLowerCase()),
  byIds: async (ids) => [ASTRO, ZELDA, BEAT, OBSCUR].filter((x) => ids.includes(x.igdbId)),
  bySteamAppIds: async () => new Map(),
};
const pg = (externalId: string, title: string, platform: PlayedGame['platform'], playtimeMinutes: number | null = null, played = true): PlayedGame => ({ externalId, title, platform, playtimeMinutes, lastPlayedAt: null, played });

type Fake = AccountSource & { games: PlayedGame[]; secrets: string[]; connects: [string, string | undefined][]; fail: Error | null };
/** Faux service : `played` rend `games` et renouvelle le jeton (« s1 » → « s2 » → …). */
function fake(withBegin = false): Fake {
  let n = 1;
  const s: Fake = {
    games: [], secrets: [], connects: [], fail: null,
    async connect(input, state) {
      s.connects.push([input, state]);
      if (input === 'refusé') throw new AccountAuthError('non');
      return { accountId: 'acc', label: 'Camille', secret: 's1' };
    },
    async played(secret) {
      s.secrets.push(secret);
      if (s.fail) throw s.fail;
      return { games: s.games, secret: `s${++n}` };
    },
  };
  if (withBegin) s.begin = () => ({ url: 'https://connexion.test/?state=ETAT', state: 'ETAT' });
  return s;
}
const world = (accounts: Partial<Record<Provider, AccountSource>>) => rig({ igdb, accounts, secretKey: 'clé de test', publicOrigin: 'https://ludorr.test' });

async function done(r: Rig, provider: string) {
  for (let i = 0; i < 200; i++) {
    const job = (await r.get(`/api/sync/${provider}`)).body;
    if (job && job.state !== 'running') return job;
    await new Promise((res) => setImmediate(res));
  }
  throw new Error('la synchro ne se termine pas');
}

test('relier PlayStation : les jeux arrivent sur leur console, avec le temps de jeu, et comptent comme joués', async () => {
  const psn = fake();
  psn.games = [pg('PPSA1', 'ASTRO BOT', 'ps5', 723), pg('X2', 'Obscur', 'ps4', 5)];
  const r = world({ psn });
  const res = await r.post('/api/links/psn', { input: 'jeton collé' });
  assert.deepEqual([res.status, res.body.label], [200, 'Camille']);
  const job = await done(r, 'psn');
  assert.deepEqual([job.state, job.total, job.added, job.pending], ['done', 2, 1, 1]);
  const [e] = (await r.get('/api/library')).body;
  assert.deepEqual([e.game.name, e.played, e.ownerships.map((o: any) => [o.platform, o.source, o.playtimeMinutes])], ['Astro Bot', true, [['ps5', 'psn', 723]]]);
  assert.deepEqual((await r.get('/api/links')).body.map((l: any) => [l.provider, l.label]), [['psn', 'Camille']]);
  const [p] = (await r.get('/api/pending')).body;
  assert.deepEqual([p.title, p.platform], ['Obscur', 'ps4']);
});

test('le jeton est gardé chiffré, et celui que le service renouvelle remplace l’ancien', async () => {
  const psn = fake();
  const r = world({ psn });
  await r.post('/api/links/psn', { input: 'x' });
  await done(r, 'psn');
  const stored = () => (r.db.prepare("SELECT secret FROM links WHERE provider = 'psn'").get() as { secret: string }).secret;
  assert.doesNotMatch(stored(), /^s\d$/);
  await r.post('/api/sync/psn');
  await done(r, 'psn');
  assert.deepEqual(psn.secrets, ['s1', 's2']);
});

test('resynchroniser met à jour le temps de jeu sans créer de doublon', async () => {
  const nintendo = fake(true);
  nintendo.games = [pg('HAC:1', 'The Legend of Zelda: Breath of the Wild', 'switch', 100)];
  const r = world({ nintendo });
  await r.get('/api/links/nintendo/begin');
  await r.post('/api/links/nintendo', { input: 'lien' });
  await done(r, 'nintendo');
  nintendo.games = [pg('HAC:1', 'The Legend of Zelda: Breath of the Wild', 'switch', 250)];
  await r.post('/api/sync/nintendo');
  const job = await done(r, 'nintendo');
  assert.deepEqual([job.added, job.updated], [0, 1]);
  const lib = (await r.get('/api/library')).body;
  assert.deepEqual(lib.map((e: any) => e.ownerships.map((o: any) => [o.platform, o.playtimeMinutes])), [[['switch', 250]]]);
});

test('un jeu seulement acheté (Meta Quest) n’est pas marqué joué', async () => {
  const quest = fake();
  quest.games = [pg('1', 'Beat Saber', 'quest', null, false)];
  const r = world({ quest });
  await r.post('/api/links/quest', { input: 'jeton' });
  await done(r, 'quest');
  const [e] = (await r.get('/api/library')).body;
  assert.deepEqual([e.game.name, e.played, e.ownerships[0].platform], ['Beat Saber', false, 'quest']);
});

test('un titre joué mais non reconnu reste « joué » une fois résolu', async () => {
  const psn = fake();
  psn.games = [pg('X2', 'Obscur', 'ps3')];
  const r = world({ psn });
  await r.post('/api/links/psn', { input: 'x' });
  await done(r, 'psn');
  const [p] = (await r.get('/api/pending')).body;
  const e = (await r.post(`/api/pending/${p.id}/resolve`, { igdbId: 999 })).body;
  assert.deepEqual([e.played, e.ownerships[0].platform], [true, 'ps3']);
});

test('Nintendo : la page de connexion est demandée d’abord, et son secret sert à la liaison', async () => {
  const nintendo = fake(true);
  const r = world({ nintendo });
  assert.equal((await r.post('/api/links/nintendo', { input: 'lien' })).status, 200);
  assert.deepEqual(nintendo.connects[0], ['lien', undefined]);
  assert.deepEqual((await r.get('/api/links/nintendo/begin')).body, { url: 'https://connexion.test/?state=ETAT' });
  await r.post('/api/links/nintendo', { input: 'lien' });
  assert.deepEqual(nintendo.connects[1], ['lien', 'ETAT']);
  // Un mauvais collage ne périme pas la page de connexion déjà ouverte.
  await r.get('/api/links/nintendo/begin');
  assert.equal((await r.post('/api/links/nintendo', { input: 'refusé' })).status, 400);
  await r.post('/api/links/nintendo', { input: 'bon lien' });
  assert.deepEqual(nintendo.connects.at(-1), ['bon lien', 'ETAT']);
  // Une fois le compte relié, le secret ne sert plus.
  await r.post('/api/links/nintendo', { input: 'encore' });
  assert.deepEqual(nintendo.connects.at(-1), ['encore', undefined]);
});

test('liaison refusée : message clair, aucun compte relié', async () => {
  const r = world({ psn: fake() });
  const res = await r.post('/api/links/psn', { input: 'refusé' });
  assert.deepEqual([res.status, res.body.error], [400, 'psn_refuse']);
  assert.equal((await r.post('/api/links/psn', { input: '  ' })).status, 400);
  assert.deepEqual((await r.get('/api/links')).body, []);
});

test('session expirée à la synchro : le membre est invité à relier son compte de nouveau', async () => {
  const psn = fake();
  const r = world({ psn });
  await r.post('/api/links/psn', { input: 'x' });
  await done(r, 'psn');
  psn.fail = new AccountAuthError('expiré');
  await r.post('/api/sync/psn');
  const job = await done(r, 'psn');
  assert.equal(job.state, 'error');
  assert.match(job.error, /PlayStation.*Relie/);
  assert.match((await r.get('/api/links')).body[0].lastError, /PlayStation/);
});

test('Xbox : le retour de Microsoft relie le compte si l’état est le bon, et ramène aux réglages', async () => {
  const xbox = fake(true);
  const r = world({ xbox });
  const early = await r.get('/api/links/xbox/callback?code=C&state=ETAT');
  assert.equal(early.status, 302);
  assert.match(early.headers.get('location')!, /xbox=refuse/);
  await r.get('/api/links/xbox/begin');
  const wrong = await r.get('/api/links/xbox/callback?code=C&state=AUTRE');
  assert.match(wrong.headers.get('location')!, /xbox=refuse/);
  assert.deepEqual((await r.get('/api/links')).body, []);
  await r.get('/api/links/xbox/begin');
  const ok = await r.get('/api/links/xbox/callback?code=C&state=ETAT');
  assert.equal(ok.headers.get('location'), '/#/reglages');
  assert.deepEqual(xbox.connects.at(-1), ['C', 'ETAT']);
  assert.deepEqual((await r.get('/api/links')).body.map((l: any) => l.provider), ['xbox']);
  // L'état ne sert qu'une fois.
  assert.match((await r.get('/api/links/xbox/callback?code=C&state=ETAT')).headers.get('location')!, /xbox=refuse/);
  assert.equal((await r.get('/api/links/n%27importe/callback?code=C')).headers.get('location'), '/#/reglages');
});

test('un import non configuré est annoncé éteint, et refuse poliment', async () => {
  const r = world({ psn: fake() });
  const f = (await r.get('/api/me')).body.features;
  assert.deepEqual([f.psn, f.nintendo, f.xbox, f.quest], [true, false, false, false]);
  assert.equal((await r.post('/api/links/xbox', { input: 'x' })).status, 503);
  assert.equal((await r.get('/api/links/xbox/begin')).status, 503);
  assert.equal((await rig({ igdb, accounts: { psn: fake() } }).get('/api/me')).body.features.psn, false);
});

test('le jeton renouvelé est gardé même si la lecture des jeux échoue ensuite', async () => {
  const psn = fake();
  const r = world({ psn });
  await r.post('/api/links/psn', { input: 'x' });
  await done(r, 'psn');
  const real = psn.played;
  psn.played = async (secret, rotated) => { psn.secrets.push(secret); rotated?.('s9'); throw new AccountUnavailableError('panne après le renouvellement'); };
  await r.post('/api/sync/psn');
  assert.equal((await done(r, 'psn')).state, 'error');
  psn.played = real;
  await r.post('/api/sync/psn');
  await done(r, 'psn');
  assert.equal(psn.secrets.at(-1), 's9');
});

test('Xbox ne se relie que par le retour de Microsoft, jamais par un code collé', async () => {
  const xbox = Object.assign(fake(true), { redirectOnly: true });
  const r = world({ xbox });
  await r.get('/api/links/xbox/begin');
  assert.equal((await r.post('/api/links/xbox', { input: 'CODE' })).status, 400);
  assert.deepEqual(xbox.connects, []);
});

test('un jeu importé d’une console par son titre, puis de Steam sous une autre fiche du même nom : une seule fiche', async () => {
  const psn = fake();
  psn.games = [pg('PPSA1', 'ASTRO BOT', 'ps5', 723)];
  const r = world({ psn });
  await r.post('/api/links/psn', { input: 'x' });
  await done(r, 'psn');
  const twin = { ...ASTRO, igdbId: 77, platformHints: undefined } as never;
  const { id } = ensureEntry(r.db, 1, upsertGame(r.db, twin, 0), 0);
  addOwnership(r.db, id, { platform: 'steam', source: 'steam', externalId: '42', playtimeMinutes: 10 });
  assert.equal(mergeGuessedDuplicates(r.db, 1), 1);
  const lib = (await r.get('/api/library')).body;
  assert.deepEqual(lib.map((e: any) => [e.played, e.ownerships.map((o: any) => o.platform).sort()]), [[true, ['ps5', 'steam']]]);
});
