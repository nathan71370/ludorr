import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, type Rig } from './apptest.ts';
import { upsertGame } from './games.ts';

const NAMES = ['Overcooked', 'Mario Kart', 'Rocket League', 'Fall Guys', 'It Takes Two', 'Solo Quest'];
/** Six jeux que Camille, Bob et Alice ont tous ; le dernier ne se joue que seul. */
async function shared(r: Rig, who = [1, 2, 3]): Promise<Record<string, number>> {
  const ids: Record<string, number> = {};
  for (const name of NAMES) ids[name] = upsertGame(r.db, { igdbId: null, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: name === 'Solo Quest' ? ['Single player'] : ['Multiplayer'], summary: null }, r.now());
  for (const u of who) {
    r.as(u, ['', 'Camille', 'Bob', 'Alice'][u]);
    for (const name of NAMES) await r.post('/api/entries', { gameId: ids[name], platforms: [{ platform: 'steam' }] });
  }
  r.as(1, 'Camille');
  return ids;
}
const names = (v: any) => v.options.map((o: any) => o.game.name).sort();

test('lancer un vote propose quatre jeux que tout le monde a, jouables à plusieurs', async () => {
  const r = rig();
  await shared(r);
  const res = await r.post('/api/votes', { members: [2, 3] });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.options.length, 4);
  assert.ok(!names(res.body).includes('Solo Quest'));
  assert.deepEqual(res.body.members.map((m: any) => [m.pseudo, m.voted]), [['Camille', false], ['Alice', false], ['Bob', false]]);
  assert.deepEqual([res.body.open, res.body.mine, res.body.by.pseudo], [true, true, 'Camille']);
});

test('les autres sont prévenus, et voient le vote ; un membre hors du vote ne le voit pas', async () => {
  const r = rig();
  await shared(r);
  const { body: v } = await r.post('/api/votes', { members: [2] });
  r.as(2, 'Bob');
  assert.deepEqual((await r.get('/api/notifications')).body.filter((n: any) => n.kind === 'vote').map((n: any) => [n.value, n.data.by]), [[String(v.id), 'Camille']]);
  assert.deepEqual((await r.get('/api/votes')).body.map((x: any) => x.id), [v.id]);
  r.as(3, 'Alice');
  assert.deepEqual((await r.get('/api/votes')).body, []);
  assert.equal((await r.get(`/api/votes/${v.id}`)).status, 404);
  assert.equal((await r.put(`/api/votes/${v.id}/ballot`, { games: [] })).status, 404);
});

test('chacun approuve autant de jeux qu’il veut ; le vote se ferme quand tout le monde a voté', async () => {
  const r = rig();
  await shared(r);
  const { body: v } = await r.post('/api/votes', { members: [2, 3] });
  const [a, b, c] = v.options.map((o: any) => o.game.id);
  await r.put(`/api/votes/${v.id}/ballot`, { games: [a, b] });
  r.as(2, 'Bob');
  const mid = await r.put(`/api/votes/${v.id}/ballot`, { games: [b, c, 99999] });
  assert.equal(mid.body.open, true);
  assert.deepEqual(mid.body.options.find((o: any) => o.game.id === b).voters.map((w: any) => w.pseudo), ['Bob', 'Camille']);
  r.as(3, 'Alice');
  const end = await r.put(`/api/votes/${v.id}/ballot`, { games: [b] });
  assert.equal(end.body.open, false);
  assert.equal(end.body.winner.id, b);
  assert.equal((await r.put(`/api/votes/${v.id}/ballot`, { games: [a] })).status, 409);
  r.as(1, 'Camille');
  const told = (await r.get('/api/notifications')).body.find((n: any) => n.kind === 'vote_result');
  assert.deepEqual([told.value, told.data.game], [String(v.id), end.body.winner.name]);
});

test('celui qui a lancé le vote peut le clore ; à égalité, le sort décide entre les premiers', async () => {
  const r = rig({ random: () => 0.99 });
  await shared(r);
  const { body: v } = await r.post('/api/votes', { members: [2] });
  const [a, b] = v.options.map((o: any) => o.game.id);
  await r.put(`/api/votes/${v.id}/ballot`, { games: [a, b] });
  r.as(2, 'Bob');
  assert.equal((await r.post(`/api/votes/${v.id}/close`)).status, 403);
  r.as(1, 'Camille');
  const end = await r.post(`/api/votes/${v.id}/close`);
  assert.equal(end.body.open, false);
  assert.equal(end.body.winner.id, Math.max(a, b));
});

test('un seul vote ouvert à la fois par personne ; il faut au moins deux jeux en commun', async () => {
  const r = rig();
  await shared(r, [1, 2]);
  const { body: v } = await r.post('/api/votes', { members: [2] });
  const again = await r.post('/api/votes', { members: [2] });
  assert.deepEqual([again.status, again.body.error, again.body.id], [409, 'vote_en_cours', v.id]);
  await r.del(`/api/votes/${v.id}`);
  assert.equal((await r.get(`/api/votes/${v.id}`)).status, 404);
  const none = await r.post('/api/votes', { members: [3] });
  assert.deepEqual([none.status, none.body.error], [409, 'pas_assez_de_jeux']);
  assert.equal((await r.post('/api/votes', { members: [] })).status, 400);
  assert.equal((await r.post('/api/votes', { members: [42] })).status, 400);
});

test('celui qui a lancé le vote peut changer les jeux proposés, entre deux et huit', async () => {
  const r = rig();
  const ids = await shared(r);
  const { body: v } = await r.post('/api/votes', { members: [2] });
  const out = NAMES.filter((n) => !names(v).includes(n));
  assert.deepEqual(v.canAdd.map((g: any) => g.name).sort(), [...out].sort());
  const added = await r.put(`/api/votes/${v.id}/options/${ids[out[0]]}`);
  assert.equal(added.body.options.length, 5);
  const first = v.options[0].game.id;
  await r.put(`/api/votes/${v.id}/ballot`, { games: [first] });
  const removed = await r.del(`/api/votes/${v.id}/options/${first}`);
  assert.equal(removed.body.options.length, 4);
  assert.ok(removed.body.options.every((o: any) => o.voters.length === 0));
  r.as(2, 'Bob');
  assert.equal((await r.del(`/api/votes/${v.id}/options/${v.options[1].game.id}`)).status, 403);
  r.as(1, 'Camille');
  const stranger = upsertGame(r.db, { igdbId: null, name: 'Pas en commun', coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, r.now());
  assert.equal((await r.put(`/api/votes/${v.id}/options/${stranger}`)).status, 400);
});
