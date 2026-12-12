import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './apptest.ts';
import { createIgdb, IgdbUnavailableError, sagaNames } from './igdb.ts';
import type { Igdb, IgdbGame } from './types.ts';

/** Faux IGDB + Twitch : horloge simulée, appels enregistrés. */
function world(opts: { respond?: (url: string, body: string, n: number) => Response | undefined; expiresIn?: number } = {}) {
  let clock = 1_000_000;
  const calls: { url: string; body: string; at: number }[] = [];
  let tokens = 0;
  const fetchFake = (async (input: any, init?: any) => {
    const url = String(input);
    const body = String(init?.body ?? '');
    if (url.startsWith('https://id.twitch.tv/')) {
      tokens++;
      return Response.json({ access_token: `tok${tokens}`, expires_in: opts.expiresIn ?? 3600, token_type: 'bearer' });
    }
    calls.push({ url, body, at: clock });
    const custom = opts.respond?.(url, body, calls.length);
    if (custom) return custom;
    if (url.endsWith('/external_games')) {
      const uids = [...body.matchAll(/"(\d+)"/g)].map((m) => m[1]);
      return Response.json(uids.map((uid) => ({ id: Number(uid), uid, game: Number(uid) + 1000, external_game_source: 1 })));
    }
    const ids = /where id = \(([\d,]+)\)/.exec(body)?.[1].split(',').map(Number) ?? [7];
    return Response.json(ids.map((id) => ({ id, name: `Jeu ${id}`, cover: { image_id: `co${id}` }, first_release_date: 1600000000, genres: [{ name: 'Simulator' }], themes: [{ name: 'Sandbox' }], game_modes: [{ name: 'Multiplayer' }], summary: 'Résumé', platforms: [6, 130, 9999] })));
  }) as typeof fetch;
  const igdb = createIgdb({ clientId: 'cid', clientSecret: 'sec', fetch: fetchFake, now: () => clock, sleep: async (ms) => { clock += ms; } });
  return { igdb, calls, tokens: () => tokens, advance: (ms: number) => { clock += ms; } };
}

test('la recherche traduit la réponse IGDB', async () => {
  const w = world();
  const [g] = await w.igdb.search('jeu');
  assert.deepEqual(g, { igdbId: 7, name: 'Jeu 7', coverImageId: 'co7', releaseDate: 1600000000000, genres: ['Simulator'], themes: ['Sandbox'], modes: ['Multiplayer'], summary: 'Résumé', sagas: [], platformHints: ['pc_other', 'switch'] });
  assert.match(w.calls[0].body, /search "jeu"/);
});

test('les guillemets de la recherche sont neutralisés', async () => {
  const w = world();
  await w.igdb.search('a"; fields *; "');
  assert.ok(!/"; fields \*/.test(w.calls[0].body), w.calls[0].body);
});

test('le jeton n’est demandé qu’une fois, puis redemandé à l’expiration', async () => {
  const w = world({ expiresIn: 3600 });
  await w.igdb.search('a');
  await w.igdb.search('b');
  assert.equal(w.tokens(), 1);
  w.advance(3600_000);
  await w.igdb.search('c');
  assert.equal(w.tokens(), 2);
});

test('1 200 appid Steam : des lots, et jamais plus de 4 appels par seconde', async () => {
  const w = world();
  const appIds = Array.from({ length: 1200 }, (_, i) => i + 1);
  const map = await w.igdb.bySteamAppIds(appIds);
  assert.equal(map.size, 1200);
  assert.equal(map.get(5)!.igdbId, 1005);
  assert.ok(w.calls.length <= 30, `${w.calls.length} appels`);
  for (let i = 4; i < w.calls.length; i++) assert.ok(w.calls[i].at - w.calls[i - 4].at >= 1000, `appels ${i - 4}..${i} dans la même seconde`);
});

test('les correspondances d’une autre boutique que Steam sont ignorées', async () => {
  const w = world({ respond: (url) => (url.endsWith('/external_games') ? Response.json([{ uid: '620', game: 1, external_game_source: 5 }, { uid: '620', game: 72, external_game_source: 1 }]) : undefined) });
  const map = await w.igdb.bySteamAppIds([620]);
  assert.equal(map.get(620)!.igdbId, 72);
});

test('un 429 est retenté une fois, puis IGDB est déclaré indisponible', async () => {
  const once = world({ respond: (_u, _b, n) => (n === 1 ? new Response('', { status: 429 }) : undefined) });
  assert.equal((await once.igdb.search('a')).length, 1);
  const always = world({ respond: () => new Response('', { status: 429 }) });
  await assert.rejects(always.igdb.search('a'), IgdbUnavailableError);
  assert.equal(always.calls.length, 2);
});

test('une panne réseau devient IgdbUnavailableError', async () => {
  const w = world({ respond: () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(w.igdb.search('a'), IgdbUnavailableError);
});

const HADES: IgdbGame = { igdbId: 113112, name: 'Hades', coverImageId: 'co39vc', releaseDate: 1600300800000, genres: ['Role-playing (RPG)'], themes: ['Action'], modes: ['Single player'], summary: 'Defy the god of the dead.', platformHints: ['pc_other', 'switch'] };
export function fakeIgdb(over: Partial<Igdb> = {}): Igdb {
  return { search: async () => [HADES], byIds: async (ids) => (ids.includes(HADES.igdbId) ? [HADES] : []), bySteamAppIds: async () => new Map(), searchExact: async () => [], ...over };
}

test('/api/search sans IGDB répond 503', async () => {
  const r = rig();
  const res = await r.get('/api/search?q=hades');
  assert.equal(res.status, 503);
  assert.equal(res.body.error, 'igdb_unavailable');
});

test('/api/search répond 503 quand IGDB est en panne', async () => {
  const r = rig({ igdb: fakeIgdb({ search: async () => { throw new IgdbUnavailableError('panne'); } }) });
  assert.equal((await r.get('/api/search?q=hades')).status, 503);
});

test('/api/search renvoie les jeux, et rien pour une recherche trop courte', async () => {
  const r = rig({ igdb: fakeIgdb() });
  assert.equal((await r.get('/api/search?q=hades')).body[0].name, 'Hades');
  assert.deepEqual((await r.get('/api/search?q=h')).body, []);
});

test('enregistrer deux fois le même jeu IGDB donne le même identifiant', async () => {
  const r = rig({ igdb: fakeIgdb() });
  const a = await r.post('/api/games', { igdbId: 113112 });
  const b = await r.post('/api/games', { igdbId: 113112 });
  assert.equal(a.status, 200);
  assert.equal(a.body.gameId, b.body.gameId);
  assert.equal((await r.post('/api/games', { igdbId: 1 })).status, 404);
});

test('un jeu hors base s’ajoute avec un nom libre', async () => {
  const r = rig();
  const res = await r.post('/api/games/custom', { name: '  Mon jeu maison ', genres: ['Puzzle'] });
  assert.equal(res.status, 200);
  const e = await r.post('/api/entries', { gameId: res.body.gameId, platforms: [{ platform: 'android' }] });
  assert.equal(e.body.game.name, 'Mon jeu maison');
  assert.deepEqual(e.body.game.genres, ['Puzzle']);
  assert.equal((await r.post('/api/games/custom', { name: ' ' })).status, 400);
});

test('une barre oblique inversée ne casse pas la requête', async () => {
  const w = world();
  await w.igdb.search('Foo\\');
  assert.ok(!w.calls[0].body.includes('\\'), w.calls[0].body);
});

test('durée pour finir : en minutes, depuis le temps « normal », sinon le plus court connu', async () => {
  const w = world({
    respond: (url) => (url.endsWith('/game_time_to_beats') ? Response.json([
      { game_id: 1, hastily: 36000, normally: 54000, completely: 90000 },
      { game_id: 2, hastily: 7200 },
      { game_id: 3, count: 0 },
    ]) : undefined),
  });
  const out = await w.igdb.timeToBeat!([1, 2, 3, 4]);
  assert.deepEqual([...out.entries()], [[1, 900], [2, 120]]);
  assert.match(w.calls[0].url, /\/game_time_to_beats$/);
  assert.match(w.calls[0].body, /where game_id = \(1,2,3,4\)/);
});

test('sagaNames merges series and franchises without duplicates', () => {
  assert.deepEqual(sagaNames({ collections: [{ name: 'Super Mario' }], franchises: [{ name: 'Mario' }, { name: 'super mario' }], franchise: { name: 'Mario' } }), ['Super Mario', 'Mario']);
  assert.deepEqual(sagaNames({}), []);
  assert.deepEqual(sagaNames({ collections: [{ name: ' Pokémon ' }], franchises: [{ name: 'Pokemon' }, {}] }), ['Pokémon']);
});

test('a fetched game carries the series and franchises IGDB attaches to it', async () => {
  const w = world({ respond: (url) => (url.endsWith('/games') ? Response.json([{ id: 5, name: 'Super Mario Odyssey', collections: [{ name: 'Super Mario' }], franchises: [{ name: 'Mario' }] }]) : undefined) });
  const [g] = await w.igdb.byIds([5]);
  assert.deepEqual(g.sagas, ['Super Mario', 'Mario']);
  assert.match(w.calls[0].body, /collections\.name, franchises\.name, franchise\.name/);
});

test('sagas are asked for a batch of games, with an empty list for games that have none', async () => {
  const w = world({ respond: () => Response.json([{ id: 1, collections: [{ name: 'Dark Souls' }] }, { id: 2 }]) });
  const found = await w.igdb.sagas!([1, 2]);
  assert.deepEqual([...found], [[1, ['Dark Souls']], [2, []]]);
  assert.equal(w.calls[0].body, 'fields collections.name, franchises.name, franchise.name; where id = (1,2); limit 500;');
});
