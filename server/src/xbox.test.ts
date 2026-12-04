import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountAuthError, AccountUnavailableError } from './accounts.ts';
import { createXbox, parseXblKey, xboxPlatform } from './xbox.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Call = { url: URL; init: RequestInit };
function openxbl(routes: Record<string, (c: Call) => Response>) {
  const calls: Call[] = [];
  const f = (async (input: string | URL, init: RequestInit = {}) => {
    const c = { url: new URL(String(input)), init };
    calls.push(c);
    for (const [part, reply] of Object.entries(routes)) if (c.url.pathname.endsWith(part)) return reply(c);
    return json({}, 404);
  }) as typeof fetch;
  return { f, calls };
}
const KEY = 'abcd1234-ef56-7890-abcd-1234567890ab';
const ACCOUNT = () => json({ content: { profileUsers: [{ id: '2533', settings: [{ id: 'Gamerscore', value: '100' }, { id: 'Gamertag', value: 'CamilleXbox' }] }] }, code: 200 });
const TITLES = [
  { titleId: '111', name: 'Halo Infinite', type: 'Game', devices: ['PC', 'XboxOne', 'XboxSeries'], titleHistory: { lastTimePlayed: '2026-10-01T10:00:00Z' } },
  { titleId: '222', name: 'Fable II', type: 'Game', devices: ['Xbox360'], titleHistory: { lastTimePlayed: '2010-01-01T00:00:00Z' } },
  { titleId: '333', name: 'Netflix', type: 'Application', devices: ['XboxOne'] },
  { titleId: '444', name: 'Jeu mobile', type: 'Game', devices: ['Mobile'] },
];

test('xboxPlatform : la console la plus récente du jeu, le PC seulement s’il n’existe que là', () => {
  assert.equal(xboxPlatform(['PC', 'XboxOne', 'XboxSeries']), 'xbox_series');
  assert.equal(xboxPlatform(['XboxOne']), 'xbox_one');
  assert.equal(xboxPlatform(['Xbox360']), 'xbox_360');
  assert.equal(xboxPlatform(['PC']), 'xbox_pc');
  assert.equal(xboxPlatform(['Win32']), 'xbox_pc');
  assert.equal(xboxPlatform(['Mobile']), null);
  assert.equal(xboxPlatform(undefined), null);
});

test('parseXblKey accepte une clé collée, avec ou sans guillemets, et refuse le reste', () => {
  assert.equal(parseXblKey(`  "${KEY}" `), KEY);
  assert.equal(parseXblKey('deux mots'), null);
  assert.equal(parseXblKey('court'), null);
  assert.equal(parseXblKey(''), null);
});

test('relier : la clé collée est essayée tout de suite et donne le gamertag', async () => {
  const { f, calls } = openxbl({ '/account': ACCOUNT });
  const x = createXbox({ fetch: f });
  assert.equal(x.begin, undefined);
  assert.deepEqual(await x.connect(` ${KEY} `), { accountId: '2533', label: 'CamilleXbox', secret: KEY });
  assert.equal((calls[0].init.headers as Record<string, string>)['X-Authorization'], KEY);
  await assert.rejects(x.connect('pas une clé'), AccountAuthError);
});

test('jeux joués : les jeux seulement, leur console, la date, et les minutes quand Xbox les donne', async () => {
  const { f, calls } = openxbl({
    '/titles': () => json({ content: { xuid: '2533', titles: TITLES }, code: 200 }),
    '/player/stats': () => json({ content: { statlistscollection: [{ stats: [{ name: 'MinutesPlayed', titleid: '111', value: '1234' }, { name: 'MinutesPlayed', titleid: '222' }] }] }, code: 200 }),
  });
  const { games, secret } = await createXbox({ fetch: f }).played(KEY);
  assert.equal(secret, KEY);
  const stats = JSON.parse(String(calls[1].init.body));
  assert.deepEqual(stats.xuids, ['2533']);
  assert.deepEqual(stats.stats, [{ name: 'MinutesPlayed', titleId: '111' }, { name: 'MinutesPlayed', titleId: '222' }]);
  assert.deepEqual(games, [
    { externalId: '111', title: 'Halo Infinite', platform: 'xbox_series', playtimeMinutes: 1234, lastPlayedAt: Date.parse('2026-10-01T10:00:00Z'), played: true },
    { externalId: '222', title: 'Fable II', platform: 'xbox_360', playtimeMinutes: null, lastPlayedAt: Date.parse('2010-01-01T00:00:00Z'), played: true },
  ]);
});

test('jeux joués : une réponse sans enveloppe est lue aussi, et les minutes en panne ne font pas perdre la liste', async () => {
  const { f } = openxbl({ '/titles': () => json({ xuid: '2533', titles: TITLES.slice(0, 1) }), '/player/stats': () => json({}, 500) });
  assert.deepEqual((await createXbox({ fetch: f }).played(KEY)).games.map((g) => [g.title, g.playtimeMinutes]), [['Halo Infinite', null]]);
});

test('clé refusée → AccountAuthError ; quota dépassé, panne ou réponse inattendue → AccountUnavailableError', async () => {
  const refused = () => json({ code: 'ERROR', message: 'Invalid API key.' }, 401);
  await assert.rejects(createXbox({ fetch: openxbl({ '/account': refused }).f }).connect(KEY), AccountAuthError);
  await assert.rejects(createXbox({ fetch: openxbl({ '/titles': refused }).f }).played(KEY), AccountAuthError);
  await assert.rejects(createXbox({ fetch: openxbl({ '/titles': () => json({ code: 'RATE_LIMIT_EXCEEDED' }, 429) }).f }).played(KEY), (e: Error) => e instanceof AccountUnavailableError && /quota/.test(e.message));
  await assert.rejects(createXbox({ fetch: openxbl({ '/titles': () => new Response('oups', { status: 500 }) }).f }).played(KEY), AccountUnavailableError);
  await assert.rejects(createXbox({ fetch: openxbl({ '/titles': () => json({ content: {}, code: 200 }) }).f }).played(KEY), AccountUnavailableError);
  await assert.rejects(createXbox({ fetch: (async () => { throw new Error('réseau'); }) as typeof fetch }).played(KEY), AccountUnavailableError);
});
