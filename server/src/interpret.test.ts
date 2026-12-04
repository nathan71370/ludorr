import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLlmInterpreter, keywordInterpreter, sanitizeFilters } from './interpret.ts';
import type { Vocabulary } from './types.ts';

const VOCAB: Vocabulary = { genres: ['Simulator', 'Role-playing (RPG)', 'Shooter'], themes: ['Horror', 'Open world'], modes: ['Single player', 'Multiplayer', 'Co-operative'], platforms: ['steam', 'switch', 'ps5'] };
const TODAY = '2026-12-03';
const kw = (s: string) => keywordInterpreter.interpret(s, VOCAB, TODAY);

test('mots-clés : simulation, récent, jamais joué', async () => {
  assert.deepEqual(await kw('un jeu de simulation récent que je n’ai jamais joué'), { genres: ['Simulator'], releasedAfter: '2023-12-03', played: 'never' });
});
test('mots-clés : multi sur switch', async () => {
  assert.deepEqual(await kw('un truc multi sur switch'), { modes: ['Multiplayer'], platforms: ['switch'] });
});
test('mots-clés : bien noté', async () => {
  assert.deepEqual(await kw('un jeu que j’ai bien noté'), { minRating: 8 });
});
test('mots-clés : coop, horreur, monde ouvert, playstation', async () => {
  assert.deepEqual(await kw('Un jeu d’HORREUR en coop'), { themes: ['Horror'], modes: ['Co-operative'] });
  assert.deepEqual(await kw('un rpg en monde ouvert sur playstation'), { genres: ['Role-playing (RPG)'], themes: ['Open world'], platforms: ['ps5', 'ps4', 'ps3', 'ps2', 'ps1'] });
});
test('mots-clés : « plateforme » seul n’est pas un genre, « jeu de plateforme » si', async () => {
  assert.deepEqual(await kw('peu importe la plateforme'), {});
  assert.deepEqual(await kw('un jeu de plateforme'), { genres: ['Platform'] });
});
test('mots-clés : phrase vide ou sans indice', async () => {
  assert.deepEqual(await kw(''), {});
  assert.deepEqual(await kw('surprends-moi'), {});
});

test('sanitize : ne garde que le vocabulaire, sans tenir compte de la casse ni des accents', () => {
  assert.deepEqual(sanitizeFilters({ genres: ['simulator', 'Licorne'], themes: ['HORROR'], modes: ['multiplayer'], platforms: ['switch', 'minitel'] }, VOCAB), { genres: ['Simulator'], themes: ['Horror'], modes: ['Multiplayer'], platforms: ['switch'] });
});
test('sanitize : bornes et valeurs invalides', () => {
  assert.deepEqual(sanitizeFilters({ minRating: 15, releasedAfter: 'bientôt', releasedBefore: '2020-01-01', played: 'peut-être', rated: 'oui', stillOwned: false, maxPlaytimeMinutes: -3, text: 42 }, VOCAB), { releasedBefore: '2020-01-01', stillOwned: false });
  assert.deepEqual(sanitizeFilters({ minRating: -2, releasedAfter: '2024-13-45', played: 'never', rated: true, text: '  zelda  ' }, VOCAB), { played: 'never', rated: true, text: 'zelda' });
});
test('sanitize : une entrée qui n’est pas un objet donne des filtres vides', () => {
  for (const raw of [null, 'x', 42, [], undefined]) assert.deepEqual(sanitizeFilters(raw, VOCAB), {});
});
test('sanitize : une liste vide ou entièrement inconnue disparaît', () => {
  assert.deepEqual(sanitizeFilters({ genres: [], themes: ['Licorne'], modes: 'Multiplayer' }, VOCAB), {});
});

function llm(respond: () => Response | Promise<Response>) {
  const calls: { url: string; init: any }[] = [];
  const f = (async (url: any, init?: any) => { calls.push({ url: String(url), init }); return respond(); }) as typeof fetch;
  return { it: createLlmInterpreter({ baseUrl: 'https://llm.test/v1/', apiKey: 'K', model: 'petit-modele', fetch: f, timeoutMs: 50 }), calls };
}
const reply = (content: string) => Response.json({ choices: [{ message: { content } }] });

test('LLM : appelle le point d’accès compatible OpenAI et renvoie le JSON du modèle', async () => {
  const l = llm(() => reply('{"genres":["Simulator"],"played":"never"}'));
  assert.deepEqual(await l.it.interpret('une simu', VOCAB, TODAY), { genres: ['Simulator'], played: 'never' });
  const { url, init } = l.calls[0];
  assert.equal(url, 'https://llm.test/v1/chat/completions');
  assert.equal(init.headers.Authorization, 'Bearer K');
  const body = JSON.parse(init.body);
  assert.equal(body.model, 'petit-modele');
  assert.equal(body.temperature, 0);
  assert.deepEqual(body.response_format, { type: 'json_object' });
  const prompt = JSON.stringify(body.messages);
  assert.ok(prompt.includes('Simulator') && prompt.includes(TODAY) && prompt.includes('une simu') && /JSON/.test(prompt));
});
test('LLM : une réponse qui n’est pas du JSON, une erreur HTTP ou un délai dépassé lèvent une erreur', async () => {
  await assert.rejects(llm(() => reply('Voici une idée : Hades !')).it.interpret('x', VOCAB, TODAY));
  await assert.rejects(llm(() => new Response('trop de requêtes', { status: 429 })).it.interpret('x', VOCAB, TODAY));
  await assert.rejects(llm(() => new Promise<Response>(() => {})).it.interpret('x', VOCAB, TODAY));
});

test('les mots-clés comprennent aussi une demande en anglais', async () => {
  const k = (s: string) => keywordInterpreter.interpret(s, { genres: [], themes: [], modes: [], platforms: [] }, '2026-12-04');
  assert.deepEqual(await k('a co-op horror game on Switch I have never played'), { themes: ['Horror'], modes: ['Co-operative'], platforms: ['switch'], played: 'never' });
  assert.deepEqual(await k('something recent with friends, a racing game'), { genres: ['Racing'], modes: ['Multiplayer'], releasedAfter: '2023-12-04' });
  assert.deepEqual(await k('an old puzzle game I loved, single player'), { genres: ['Puzzle'], modes: ['Single player'], releasedBefore: '2016-12-04', minRating: 8 });
  assert.deepEqual(await k('a strategy game I have not rated yet'), { genres: ['Strategy'], rated: false });
  assert.deepEqual(await k('couch split-screen fighting game'), { genres: ['Fighting'], modes: ['Split screen'] });
});
