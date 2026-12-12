import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, DAY, type Rig } from './apptest.ts';
import { upsertGame } from './games.ts';
import { keywordInterpreter } from './interpret.ts';
import { saveLlmKey } from './llmkey.ts';
import { matches } from './pick.ts';
import type { Entry, Interpreter, PickFilters } from './types.ts';

type Spec = { genres?: string[]; modes?: string[]; themes?: string[]; yearsAgo?: number; platform?: string; rating?: number; minutes?: number; gone?: boolean; summary?: string };
async function add(r: Rig, name: string, s: Spec = {}): Promise<number> {
  const gameId = upsertGame(r.db, { igdbId: null, name, coverImageId: null, releaseDate: s.yearsAgo === undefined ? null : r.now() - s.yearsAgo * 365 * DAY, genres: s.genres ?? [], themes: s.themes ?? [], modes: s.modes ?? [], summary: s.summary ?? null }, r.now());
  const e = (await r.post('/api/entries', { gameId, platforms: [{ platform: s.platform ?? 'steam', stillOwned: !s.gone }] })).body;
  if (s.rating !== undefined) await r.patch(`/api/entries/${e.id}`, { rating: s.rating });
  if (s.minutes) r.db.prepare('UPDATE ownerships SET playtime_minutes = ? WHERE entry_id = ?').run(s.minutes, e.id);
  return e.id;
}
/** An app whose signed-in member (1) has their own key, answered by `interpreter`. */
function withLlm(interpreter: Interpreter): Rig {
  const r = rig({ secretKey: 'test', llmFactory: () => interpreter });
  saveLlmKey(r.ctx, 1, { provider: 'groq', apiKey: 'gsk_test', model: null, baseUrl: null });
  return r;
}
async function library(r: Rig) {
  await add(r, 'Sim récent jamais joué', { genres: ['Simulator'], yearsAgo: 1 });
  await add(r, 'Sim récent déjà noté', { genres: ['Simulator'], yearsAgo: 1, rating: 8 });
  await add(r, 'Sim récent déjà lancé', { genres: ['Simulator'], yearsAgo: 2, minutes: 40 });
  await add(r, 'Sim ancien jamais joué', { genres: ['Simulator'], yearsAgo: 9 });
  await add(r, 'RPG récent jamais joué', { genres: ['Role-playing (RPG)'], yearsAgo: 1 });
  await add(r, 'Coop canapé', { genres: ['Platform'], modes: ['Co-operative'], yearsAgo: 5, platform: 'switch' });
  await add(r, 'Solo pur', { genres: ['Platform'], modes: ['Single player'], yearsAgo: 5 });
  await add(r, 'Jeu Quest revendu', { genres: ['Music'], modes: ['Single player'], platform: 'quest', gone: true, rating: 9 });
}
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const pick = (r: Rig, filters: PickFilters, extra: object = {}) => r.post('/api/pick', { filters, ...extra });
/** Tous les jeux que la pioche peut sortir pour ces filtres. */
async function all(r: Rig, filters: PickFilters): Promise<string[]> {
  const seen: number[] = [], names: string[] = [];
  for (;;) {
    const res = (await pick(r, filters, { exclude: seen })).body;
    if (!res.entry) return names.sort();
    seen.push(res.entry.id);
    names.push(res.entry.game.name);
  }
}

test('simulation, récent, jamais joué', async () => {
  const r = rig();
  await library(r);
  const filters: PickFilters = { genres: ['Simulator'], releasedAfter: iso(r.now() - 3 * 365 * DAY), played: 'never' };
  const res = await pick(r, filters);
  assert.equal(res.status, 200);
  assert.equal(res.body.entry.game.name, 'Sim récent jamais joué');
  assert.equal(res.body.candidates, 1);
  assert.equal(res.body.source, 'manual');
  assert.deepEqual(res.body.filters, filters);
});

test('multijoueur trouve aussi un jeu seulement coop', async () => {
  const r = rig();
  await library(r);
  assert.deepEqual(await all(r, { modes: ['Multiplayer'] }), ['Coop canapé']);
});

test('un jeu que je n’ai plus n’est proposé que si on le demande', async () => {
  const r = rig();
  await library(r);
  assert.deepEqual(await all(r, { genres: ['Music'] }), []);
  assert.deepEqual(await all(r, { genres: ['Music'], stillOwned: false }), ['Jeu Quest revendu']);
});

test('plateforme, note minimale, texte, temps de jeu', async () => {
  const r = rig();
  await library(r);
  assert.deepEqual(await all(r, { platforms: ['switch'] }), ['Coop canapé']);
  assert.deepEqual(await all(r, { minRating: 8 }), ['Sim récent déjà noté']);
  assert.deepEqual(await all(r, { text: 'canape' }), ['Coop canapé']);
  assert.deepEqual(await all(r, { played: 'played', maxPlaytimeMinutes: 60, rated: false }), ['Sim récent déjà lancé']);
});

test('« un autre » ne repropose pas les jeux déjà vus', async () => {
  const r = rig();
  await library(r);
  assert.equal((await all(r, { genres: ['Simulator'] })).length, 4);
});

test('le hasard choisit parmi les candidats', async () => {
  let x = 0;
  const r = rig({ random: () => x });
  await library(r);
  const first = (await pick(r, { genres: ['Simulator'] })).body.entry.game.name;
  x = 0.99;
  const last = (await pick(r, { genres: ['Simulator'] })).body.entry.game.name;
  assert.notEqual(first, last);
});

test('aucun candidat : on dit quel filtre relâcher', async () => {
  const r = rig();
  await library(r);
  const res = (await pick(r, { genres: ['Role-playing (RPG)'], played: 'played' })).body;
  assert.equal(res.entry, null);
  assert.equal(res.candidates, 0);
  // sans le genre : tous les jeux joués ; sans « joué » : un seul RPG. Le genre libère le plus de candidats.
  assert.equal(res.loosen, 'genres');
});

test('jamais un jeu d’un autre membre', async () => {
  const r = rig();
  r.as(2, 'Bob');
  await add(r, 'Jeu de Bob', { genres: ['Simulator'] });
  r.as(1, 'Camille');
  assert.deepEqual(await all(r, {}), []);
});

test('le vocabulaire est celui de ma bibliothèque', async () => {
  const r = rig();
  await library(r);
  const v = (await r.get('/api/pick/vocabulary')).body;
  assert.deepEqual(v.genres.sort(), ['Music', 'Platform', 'Role-playing (RPG)', 'Simulator']);
  assert.deepEqual(v.modes.sort(), ['Co-operative', 'Single player']);
  assert.deepEqual(v.platforms.sort(), ['quest', 'steam', 'switch']);
});

test('une phrase passe par le LLM, qui reçoit le vocabulaire et la date mais aucun nom de jeu', async () => {
  let got: unknown[] = [];
  const interpreter: Interpreter = { interpret: async (...args) => { got = args; return { genres: ['simulator', 'Inconnu'], played: 'never', minRating: 15 } as PickFilters; } };
  const r = withLlm(interpreter);
  await library(r);
  const res = (await r.post('/api/pick', { sentence: 'une simu jamais jouée' })).body;
  assert.equal(res.source, 'llm');
  assert.deepEqual(res.filters, { genres: ['Simulator'], played: 'never' });
  assert.equal(got[0], 'une simu jamais jouée');
  assert.equal(got[2], '2026-12-03');
  assert.ok(!JSON.stringify(got).includes('Sim récent'));
});

test('si le LLM échoue, les mots-clés prennent le relais', async () => {
  const r = withLlm({ interpret: async () => { throw new Error('429'); } });
  await library(r);
  const res = await r.post('/api/pick', { sentence: 'un jeu de simulation récent que je n’ai jamais joué' });
  assert.equal(res.status, 200);
  assert.equal(res.body.source, 'keywords');
  assert.equal(res.body.entry.game.name, 'Sim récent jamais joué');
});

test('sans LLM configuré, une phrase passe par les mots-clés', async () => {
  const r = rig();
  await library(r);
  const res = (await r.post('/api/pick', { sentence: 'un truc multi' })).body;
  assert.equal(res.source, 'keywords');
  assert.equal(res.entry.game.name, 'Coop canapé');
});

// --- relecture finale ---

for (const answer of [{}, null, 'bla', [1], { genre: 'Simulator' }, { genres: ['Inexistant'] }]) {
  test(`une réponse du LLM vide de sens (${JSON.stringify(answer)}) laisse la main aux mots-clés`, async () => {
    const r = withLlm({ interpret: async () => answer as never });
    await add(r, 'Sim Multi', { genres: ['Simulator'], modes: ['Multiplayer'] });
    await add(r, 'Solo', { genres: ['Adventure'], modes: ['Single player'] });
    const res = await r.post('/api/pick', { sentence: 'un truc multijoueur de simulation' });
    assert.equal(res.status, 200);
    assert.equal(res.body.source, 'keywords');
    assert.deepEqual(res.body.filters, { genres: ['Simulator'], modes: ['Multiplayer'] });
    assert.equal(res.body.entry.game.name, 'Sim Multi');
  });
}

test('une note minimale hors de 0–10 est écartée, pas ramenée à 10', async () => {
  const r = withLlm({ interpret: async () => ({ minRating: 15, played: 'played' }) as never });
  await add(r, 'A', { rating: 6 });
  const res = await r.post('/api/pick', { sentence: 'un jeu déjà joué' });
  assert.deepEqual(res.body.filters, { played: 'played' });
  assert.equal(res.body.entry.game.name, 'A');
});

test('un genre demandé mais absent de ma bibliothèque ne donne aucun candidat, pas un jeu au hasard', async () => {
  const r = rig();
  await add(r, 'Solo', { genres: ['Adventure'] });
  const res = await r.post('/api/pick', { sentence: 'un jeu de course' });
  assert.deepEqual(res.body.filters, { genres: ['Racing'] });
  assert.equal(res.body.entry, null);
  assert.equal(res.body.candidates, 0);
  assert.equal(res.body.loosen, 'genres');
});

test('le tirage sait filtrer par avancement, et les mots-clés le comprennent', async () => {
  const mk = (id: number, progress: Entry['progress']): Entry => ({ id, game: { id, igdbId: null, name: `J${id}`, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, rating: null, review: null, played: progress !== null && progress !== 'backlog', neverPlayed: false, progress, ownerships: [{ platform: 'steam', source: 'manual', stillOwned: true, physical: false, playtimeMinutes: null, lastPlayedAt: null }], createdAt: 0, updatedAt: 0, ratedAt: null });
  const lib = [mk(1, 'playing'), mk(2, 'finished'), mk(3, null), mk(4, 'backlog')];
  assert.deepEqual(lib.filter((e) => matches(e, { progress: 'playing' })).map((e) => e.id), [1]);
  assert.deepEqual(lib.filter((e) => matches(e, { progress: 'backlog' })).map((e) => e.id), [4]);
  const vocab = { genres: [], themes: [], modes: [], platforms: [] };
  assert.equal((await keywordInterpreter.interpret('un jeu que j’ai commencé', vocab, '2026-12-05')).progress, 'playing');
  assert.equal((await keywordInterpreter.interpret('a game I’m in the middle of', vocab, '2026-12-05')).progress, 'playing');
  assert.equal((await keywordInterpreter.interpret('un jeu de ma liste à faire', vocab, '2026-12-05')).progress, 'backlog');
  assert.equal((await keywordInterpreter.interpret('something from my backlog', vocab, '2026-12-05')).progress, 'backlog');
  assert.equal((await keywordInterpreter.interpret('un jeu abandonné à retenter', vocab, '2026-12-05')).progress, 'dropped');
  assert.equal((await keywordInterpreter.interpret('un jeu que je n’ai pas commencé', vocab, '2026-12-05')).progress, undefined);
});

test('le tirage sait demander un jeu court ou long à finir ; sans durée connue, le jeu ne passe pas', async () => {
  const mk = (id: number, ttb: number | null): Entry => ({ id, game: { id, igdbId: null, name: `J${id}`, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null, timeToBeatMinutes: ttb }, rating: null, review: null, played: false, neverPlayed: true, progress: null, ownerships: [{ platform: 'steam', source: 'manual', stillOwned: true, physical: false, playtimeMinutes: null, lastPlayedAt: null }], createdAt: 0, updatedAt: 0, ratedAt: null });
  const lib = [mk(1, 300), mk(2, 3000), mk(3, null)];
  assert.deepEqual(lib.filter((e) => matches(e, { maxTimeToBeatMinutes: 600 })).map((e) => e.id), [1]);
  assert.deepEqual(lib.filter((e) => matches(e, { minTimeToBeatMinutes: 1800 })).map((e) => e.id), [2]);
  const vocab = { genres: [], themes: [], modes: [], platforms: [] };
  assert.equal((await keywordInterpreter.interpret('un jeu court', vocab, '2026-12-05')).maxTimeToBeatMinutes, 600);
  assert.equal((await keywordInterpreter.interpret('a short game for tonight', vocab, '2026-12-05')).maxTimeToBeatMinutes, 600);
  assert.equal((await keywordInterpreter.interpret('un long RPG', vocab, '2026-12-05')).minTimeToBeatMinutes, 1800);
});
