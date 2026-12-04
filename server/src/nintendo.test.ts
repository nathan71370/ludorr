import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { AccountAuthError, AccountUnavailableError } from './accounts.ts';
import { createNintendo, parseSessionCode } from './nintendo.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Call = { url: URL; init: RequestInit };
function nintendo(routes: Record<string, (c: Call) => Response>) {
  const calls: Call[] = [];
  const f = (async (input: string | URL, init: RequestInit = {}) => {
    const c = { url: new URL(String(input)), init };
    calls.push(c);
    for (const [part, reply] of Object.entries(routes)) if (c.url.href.includes(part)) return reply(c);
    return json({}, 404);
  }) as typeof fetch;
  return { f, calls };
}
const LINK = 'npf5c38e31cd085304b://auth#session_token_code=CODE123&state=abc&session_state=x';

test('parseSessionCode lit le lien copié sur « Choisir cette personne »', () => {
  assert.equal(parseSessionCode(LINK), 'CODE123');
  assert.equal(parseSessionCode('  ' + LINK + '  '), 'CODE123');
  assert.equal(parseSessionCode('https://accounts.nintendo.com/'), null);
  assert.equal(parseSessionCode(''), null);
});

test('begin donne la page de connexion Nintendo avec un défi dérivé du secret rendu', () => {
  const { url, state } = createNintendo().begin!();
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://accounts.nintendo.com/connect/1.0.0/authorize');
  assert.equal(u.searchParams.get('client_id'), '5c38e31cd085304b');
  assert.equal(u.searchParams.get('response_type'), 'session_token_code');
  assert.equal(u.searchParams.get('redirect_uri'), 'npf5c38e31cd085304b://auth');
  assert.equal(u.searchParams.get('session_token_code_challenge'), createHash('sha256').update(state).digest('base64url'));
  assert.notEqual(createNintendo().begin!().state, state);
});

test('relier : le lien collé devient un jeton de session, avec le surnom du compte', async () => {
  const { f, calls } = nintendo({
    '/api/session_token': () => json({ session_token: 'SESSION' }),
    '/api/token': () => json({ access_token: 'acc', id_token: 'idt', expires_in: 900 }),
    '/users/me': () => json({ id: 'abcdef', nickname: 'Camille' }),
  });
  const s = await createNintendo({ fetch: f }).connect(LINK, 'VERIFIER');
  assert.deepEqual(s, { accountId: 'abcdef', label: 'Camille', secret: 'SESSION' });
  assert.match(String(calls[0].init.body), /session_token_code=CODE123/);
  assert.match(String(calls[0].init.body), /session_token_code_verifier=VERIFIER/);
});

test('relier : code refusé ou lien illisible → AccountAuthError', async () => {
  const { f } = nintendo({ '/api/session_token': () => json({ error: 'invalid_grant' }, 400) });
  await assert.rejects(createNintendo({ fetch: f }).connect(LINK, 'V'), AccountAuthError);
  await assert.rejects(createNintendo({ fetch: f }).connect('nimporte', 'V'), AccountAuthError);
  await assert.rejects(createNintendo({ fetch: f }).connect(LINK, undefined), AccountAuthError);
});

test('jeux joués : Switch et Switch 2, temps de jeu, titres masqués écartés', async () => {
  const { f, calls } = nintendo({
    '/api/token': () => json({ access_token: 'acc', id_token: 'idt', expires_in: 900 }),
    '/play_histories': () => json({
      playHistories: [
        { titleId: '0100A', titleName: 'The Legend of Zelda: Breath of the Wild', platform: 'HAC', lastPlayedAt: '2026-11-21T10:00:00+09:00', totalPlayedMinutes: 6000 },
        { titleId: '0100B', titleName: 'Mario Kart World', platform: 'BEE', lastPlayedAt: '2026-11-22T10:00:00+09:00', totalPlayedMinutes: 300 },
        { titleId: '0100A', titleName: 'The Legend of Zelda: Breath of the Wild', platform: 'BEE', lastPlayedAt: '2026-11-23T10:00:00+09:00', totalPlayedMinutes: 40 },
        { titleId: '0100C', titleName: 'Masqué', platform: 'HAC', totalPlayedMinutes: 5 },
        { titleId: '0100D', titleName: 'Vieille console', platform: 'CTR', totalPlayedMinutes: 5 },
      ],
      hiddenTitleList: ['0100C'],
    }),
  });
  const { games, secret } = await createNintendo({ fetch: f }).played('SESSION');
  assert.equal(secret, 'SESSION');
  assert.match(String(calls[0].init.body), /SESSION/);
  assert.equal((calls[1].init.headers as Record<string, string>).Authorization, 'Bearer acc');
  assert.deepEqual(games, [
    { externalId: 'HAC:0100A', title: 'The Legend of Zelda: Breath of the Wild', platform: 'switch', playtimeMinutes: 6000, lastPlayedAt: Date.parse('2026-11-21T10:00:00+09:00'), played: true },
    { externalId: 'BEE:0100B', title: 'Mario Kart World', platform: 'switch2', playtimeMinutes: 300, lastPlayedAt: Date.parse('2026-11-22T10:00:00+09:00'), played: true },
    { externalId: 'BEE:0100A', title: 'The Legend of Zelda: Breath of the Wild', platform: 'switch2', playtimeMinutes: 40, lastPlayedAt: Date.parse('2026-11-23T10:00:00+09:00'), played: true },
  ]);
});

test('jeux joués : le jeton d’accès refusé, on réessaie avec le jeton d’identité', async () => {
  const { f, calls } = nintendo({
    '/api/token': () => json({ access_token: 'acc', id_token: 'idt', expires_in: 900 }),
    '/play_histories': (c) => ((c.init.headers as Record<string, string>).Authorization === 'Bearer idt' ? json({ playHistories: [] }) : json({}, 403)),
  });
  assert.deepEqual((await createNintendo({ fetch: f }).played('SESSION')).games, []);
  assert.equal(calls.length, 3);
});

test('session expirée → AccountAuthError ; Nintendo en maintenance ou injoignable → AccountUnavailableError', async () => {
  await assert.rejects(createNintendo({ fetch: nintendo({ '/api/token': () => json({ error: 'invalid_grant' }, 400) }).f }).played('S'), AccountAuthError);
  const down = nintendo({ '/api/token': () => json({ access_token: 'a', id_token: 'i' }), '/play_histories': () => new Response('maintenance', { status: 590 }) });
  await assert.rejects(createNintendo({ fetch: down.f }).played('S'), AccountUnavailableError);
  const refused = nintendo({ '/api/token': () => json({ access_token: 'a', id_token: 'i' }), '/play_histories': () => json({}, 403) });
  await assert.rejects(createNintendo({ fetch: refused.f }).played('S'), AccountUnavailableError);
  await assert.rejects(createNintendo({ fetch: (async () => { throw new Error('réseau'); }) as typeof fetch }).played('S'), AccountUnavailableError);
});
