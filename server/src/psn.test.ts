import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountAuthError, AccountUnavailableError } from './accounts.ts';
import { createPsn, parseDuration, parseNpsso } from './psn.ts';

const NPSSO = 'a'.repeat(64);
const jwt = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Call = { url: URL; init: RequestInit };
/** Faux Sony : `routes` associe un morceau d'adresse à une réponse. */
function sony(routes: Record<string, (c: Call) => Response>) {
  const calls: Call[] = [];
  const f = (async (input: string | URL, init: RequestInit = {}) => {
    const c = { url: new URL(String(input)), init };
    calls.push(c);
    for (const [part, reply] of Object.entries(routes)) if (c.url.href.includes(part)) return reply(c);
    return json({ error: { message: 'route inconnue' } }, 404);
  }) as typeof fetch;
  return { f, calls };
}
const TOKENS = { access_token: 'acc', refresh_token: 'ref2', id_token: jwt({ sub: '123456' }), expires_in: 3600 };
const authorize = () => new Response(null, { status: 302, headers: { Location: 'com.scee.psxandroid.scecompcall://redirect/?code=v3.abc&cid=1' } });

test('parseNpsso accepte le jeton seul ou la réponse JSON de Sony', () => {
  assert.equal(parseNpsso(NPSSO), NPSSO);
  assert.equal(parseNpsso(` {"npsso":"${NPSSO}"} `), NPSSO);
  assert.equal(parseNpsso('trop court'), null);
  assert.equal(parseNpsso('{"error":"x"}'), null);
});

test('parseDuration lit les durées de Sony en minutes', () => {
  assert.equal(parseDuration('PT228H56M33S'), 228 * 60 + 56);
  assert.equal(parseDuration('PT45M'), 45);
  assert.equal(parseDuration('PT30S'), 0);
  assert.equal(parseDuration('PT2H'), 120);
  assert.equal(parseDuration(undefined), null);
  assert.equal(parseDuration('n’importe quoi'), null);
});

test('relier : le jeton collé devient un jeton de renouvellement, avec le pseudo du compte', async () => {
  const { f, calls } = sony({
    '/oauth/authorize': authorize,
    '/oauth/token': () => json(TOKENS),
    '/profile2': () => json({ profile: { onlineId: 'Camille_PSN' } }),
  });
  const s = await createPsn({ fetch: f }).connect(`{"npsso":"${NPSSO}"}`);
  assert.deepEqual(s, { accountId: '123456', label: 'Camille_PSN', secret: 'ref2' });
  assert.equal((calls[0].init.headers as Record<string, string>).Cookie, `npsso=${NPSSO}`);
  assert.equal(calls[0].init.redirect, 'manual');
  assert.match(String(calls[1].init.body), /grant_type=authorization_code/);
  assert.match(String(calls[1].init.body), /code=v3\.abc/);
});

test('relier : le pseudo est introuvable, le compte est relié quand même', async () => {
  const { f } = sony({ '/oauth/authorize': authorize, '/oauth/token': () => json(TOKENS), '/profile2': () => json({}, 500) });
  assert.equal((await createPsn({ fetch: f }).connect(NPSSO)).label, 'Compte PlayStation');
});

test('relier : jeton expiré (Sony renvoie vers sa page de connexion) → AccountAuthError', async () => {
  const { f } = sony({ '/oauth/authorize': () => new Response(null, { status: 302, headers: { Location: 'https://my.account.sony.com/sonyacct/signin/?error=login_required&error_code=4165' } }) });
  await assert.rejects(createPsn({ fetch: f }).connect(NPSSO), AccountAuthError);
  await assert.rejects(createPsn({ fetch: f }).connect('pas un jeton'), AccountAuthError);
});

test('jeux joués : PS4 et PS5 avec temps de jeu, sur plusieurs pages, puis PS3 et Vita par les trophées', async () => {
  const page = (offset: number) => offset === 0
    ? { titles: [
        { titleId: 'PPSA01_00', name: 'ASTRO BOT', category: 'ps5_native_game', playDuration: 'PT12H3M', lastPlayedDateTime: '2026-11-01T10:00:00.12Z' },
        { titleId: 'CUSA02_00', name: 'Bloodborne™', category: 'ps4_game', playDuration: 'PT80H', lastPlayedDateTime: '2020-01-01T00:00:00Z' },
      ], nextOffset: 2, totalItemCount: 4 }
    : { titles: [
        { titleId: 'XXXX03_00', name: 'Une appli vidéo', category: 'unknown', playDuration: 'PT1H' },
        { titleId: 'CUSA04_00', name: 'Sans durée', category: 'ps4_game' },
      ], nextOffset: 4, totalItemCount: 4 };
  const { f, calls } = sony({
    '/oauth/token': () => json(TOKENS),
    '/gamelist/v2/users/me/titles': (c) => json(page(Number(c.url.searchParams.get('offset')))),
    '/trophyTitles': () => json({ trophyTitles: [
      { npCommunicationId: 'NPWR1_00', trophyTitleName: 'Uncharted 2', trophyTitlePlatform: 'PS3', lastUpdatedDateTime: '2012-05-05T00:00:00Z' },
      { npCommunicationId: 'NPWR2_00', trophyTitleName: 'Tearaway', trophyTitlePlatform: 'PSVITA', lastUpdatedDateTime: '2014-01-01T00:00:00Z' },
      { npCommunicationId: 'NPWR3_00', trophyTitleName: 'Bloodborne', trophyTitlePlatform: 'PS4', lastUpdatedDateTime: '2020-01-01T00:00:00Z' },
      { npCommunicationId: 'NPWR4_00', trophyTitleName: 'Sound Shapes', trophyTitlePlatform: 'PS3,PSVITA', lastUpdatedDateTime: '2013-01-01T00:00:00Z' },
    ], totalItemCount: 4 }),
  });
  const { games, secret } = await createPsn({ fetch: f }).played('ref1');
  assert.equal(secret, 'ref2');
  assert.match(String(calls[0].init.body), /grant_type=refresh_token/);
  assert.match(String(calls[0].init.body), /refresh_token=ref1/);
  assert.deepEqual(games, [
    { externalId: 'PPSA01_00', title: 'ASTRO BOT', platform: 'ps5', playtimeMinutes: 723, lastPlayedAt: Date.parse('2026-11-01T10:00:00.12Z'), played: true },
    { externalId: 'CUSA02_00', title: 'Bloodborne™', platform: 'ps4', playtimeMinutes: 4800, lastPlayedAt: Date.parse('2020-01-01T00:00:00Z'), played: true },
    { externalId: 'CUSA04_00', title: 'Sans durée', platform: 'ps4', playtimeMinutes: null, lastPlayedAt: null, played: true },
    { externalId: 'NPWR1_00', title: 'Uncharted 2', platform: 'ps3', playtimeMinutes: null, lastPlayedAt: Date.parse('2012-05-05T00:00:00Z'), played: true },
    { externalId: 'NPWR2_00', title: 'Tearaway', platform: 'ps_vita', playtimeMinutes: null, lastPlayedAt: Date.parse('2014-01-01T00:00:00Z'), played: true },
    { externalId: 'NPWR4_00', title: 'Sound Shapes', platform: 'ps3', playtimeMinutes: null, lastPlayedAt: Date.parse('2013-01-01T00:00:00Z'), played: true },
  ]);
});

test('jeux joués : les trophées en panne ne font pas perdre la liste principale', async () => {
  const { f } = sony({
    '/oauth/token': () => json(TOKENS),
    '/gamelist/v2/users/me/titles': () => json({ titles: [{ titleId: 'PPSA01_00', name: 'ASTRO BOT', category: 'ps5_native_game', playDuration: 'PT1H' }], totalItemCount: 1 }),
    '/trophyTitles': () => json({ error: { message: 'x' } }, 500),
  });
  assert.equal((await createPsn({ fetch: f }).played('ref1')).games.length, 1);
});

test('jeton de renouvellement refusé → AccountAuthError ; Sony en panne ou injoignable → AccountUnavailableError', async () => {
  await assert.rejects(createPsn({ fetch: sony({ '/oauth/token': () => json({ error: 'invalid_grant' }, 400) }).f }).played('ref1'), AccountAuthError);
  await assert.rejects(createPsn({ fetch: sony({ '/oauth/token': () => json({}, 503) }).f }).played('ref1'), AccountUnavailableError);
  await assert.rejects(createPsn({ fetch: sony({ '/oauth/token': () => json({ error: 'trop de demandes' }, 429) }).f }).played('ref1'), AccountUnavailableError);
  const seen: string[] = [];
  await assert.rejects(createPsn({ fetch: sony({ '/oauth/token': () => json(TOKENS), '/gamelist': () => json({}, 500) }).f }).played('ref1', (s) => seen.push(s)), AccountUnavailableError);
  assert.deepEqual(seen, ['ref2']);
  await assert.rejects(createPsn({ fetch: (async () => { throw new Error('réseau'); }) as typeof fetch }).played('ref1'), AccountUnavailableError);
  const html = sony({ '/oauth/token': () => json(TOKENS), '/gamelist': () => new Response('<html>erreur</html>', { status: 200 }) });
  await assert.rejects(createPsn({ fetch: html.f }).played('ref1'), AccountUnavailableError);
});
