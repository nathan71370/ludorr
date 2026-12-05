import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, type Rig } from './apptest.ts';
import { upsertGame } from './games.ts';

const game = (r: Rig, name: string): number => upsertGame(r.db, { igdbId: null, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, r.now());
const names = (l: any) => l.games.map((g: any) => g.name);

test('listes : créer, remplir dans l’ordre d’ajout, réordonner, retirer', async () => {
  const r = rig();
  const [a, b, c] = [game(r, 'A'), game(r, 'B'), game(r, 'C')];
  const made = await r.post('/api/lists', { name: '  Mon top  ', ranked: true });
  assert.equal(made.status, 200);
  assert.deepEqual([made.body.name, made.body.ranked, made.body.mine, made.body.games], ['Mon top', true, true, []]);
  const id = made.body.id;
  for (const g of [a, b, c]) assert.equal((await r.put(`/api/lists/${id}/games/${g}`)).status, 200);
  await r.put(`/api/lists/${id}/games/${a}`); // déjà dedans : rien ne bouge
  assert.deepEqual(names((await r.get(`/api/lists/${id}`)).body), ['A', 'B', 'C']);
  assert.deepEqual(names((await r.patch(`/api/lists/${id}`, { order: [c, a, b] })).body), ['C', 'A', 'B']);
  assert.deepEqual(names((await r.del(`/api/lists/${id}/games/${a}`)).body), ['C', 'B']);
  const all = (await r.get('/api/lists')).body;
  assert.deepEqual(all.map((l: any) => [l.name, l.ranked, l.count, l.gameIds]), [['Mon top', true, 2, [c, b]]]);
});

test('listes : un ordre qui oublie ou invente des jeux est refusé, un nom vide aussi', async () => {
  const r = rig();
  const [a, b] = [game(r, 'A'), game(r, 'B')];
  assert.equal((await r.post('/api/lists', { name: '   ' })).status, 400);
  const id = (await r.post('/api/lists', { name: 'Coop' })).body.id;
  await r.put(`/api/lists/${id}/games/${a}`); await r.put(`/api/lists/${id}/games/${b}`);
  assert.equal((await r.patch(`/api/lists/${id}`, { order: [a] })).status, 400);
  assert.equal((await r.patch(`/api/lists/${id}`, { order: [a, 999] })).status, 400);
  assert.equal((await r.put(`/api/lists/${id}/games/999`)).status, 404);
  const renamed = await r.patch(`/api/lists/${id}`, { name: 'Coop du soir', ranked: true });
  assert.deepEqual([renamed.body.name, renamed.body.ranked], ['Coop du soir', true]);
});

test('listes : les autres membres les lisent, sans pouvoir y toucher ; un non-membre n’y a pas accès', async () => {
  const r = rig();
  const a = game(r, 'A');
  const id = (await r.post('/api/lists', { name: 'Top' })).body.id;
  await r.put(`/api/lists/${id}/games/${a}`);
  r.as(2, 'Bob');
  const seen = await r.get(`/api/lists/${id}`);
  assert.deepEqual([seen.status, seen.body.mine, seen.body.owner, names(seen.body)], [200, false, 'Camille', ['A']]);
  assert.deepEqual((await r.get('/api/lists?user=1')).body.map((l: any) => l.name), ['Top']);
  assert.deepEqual((await r.get('/api/lists')).body, []);
  assert.equal((await r.patch(`/api/lists/${id}`, { name: 'Piraté' })).status, 404);
  assert.equal((await r.put(`/api/lists/${id}/games/${a}`)).status, 404);
  assert.equal((await r.del(`/api/lists/${id}`)).status, 404);
  r.as(9, 'Inconnu');
  r.setMembers([{ userId: 9, pseudo: 'Inconnu' }]);
  assert.equal((await r.get(`/api/lists/${id}`)).status, 404);
});

test('listes : supprimer une liste', async () => {
  const r = rig();
  const id = (await r.post('/api/lists', { name: 'Top' })).body.id;
  assert.equal((await r.del(`/api/lists/${id}`)).status, 200);
  assert.deepEqual((await r.get('/api/lists')).body, []);
  assert.equal((await r.get(`/api/lists/${id}`)).status, 404);
});
