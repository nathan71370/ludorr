import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, type Rig } from './apptest.ts';
import { upsertGame } from './games.ts';

const game = (r: Rig, name: string): number => upsertGame(r.db, { igdbId: null, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, r.now());
async function own(r: Rig, gameId: number, patch?: Record<string, unknown>): Promise<number> {
  const res = await r.post('/api/entries', { gameId, platforms: [{ platform: 'steam' }] });
  assert.equal(res.status, 200);
  if (patch) await r.patch(`/api/entries/${res.body.id}`, patch);
  return res.body.id;
}
const HOUR = 3_600_000;

// ---- envies ----

test('envies : les miennes et celles des potes, avec qui le veut et qui l’a', async () => {
  const r = rig();
  const hades = game(r, 'Hades'), celeste = game(r, 'Celeste');
  assert.equal((await r.post('/api/wishes', { gameId: hades })).status, 200);
  r.as(2, 'Bob');
  await r.post('/api/wishes', { gameId: hades });
  await r.post('/api/wishes', { gameId: celeste });
  r.as(3, 'Alice');
  await own(r, hades);
  r.as(1, 'Camille');
  await own(r, celeste);
  const list = (await r.get('/api/wishes')).body;
  assert.deepEqual(list.map((w: any) => [w.game.name, w.mine, w.iOwn, w.wantedBy.map((u: any) => u.pseudo), w.ownedBy.map((u: any) => u.pseudo)]), [
    ['Hades', true, false, ['Bob'], ['Alice']],
    ['Celeste', false, true, ['Bob'], []],
  ]);
});

test('envies : un jeu inconnu est refusé, vouloir deux fois ne double pas, on peut retirer', async () => {
  const r = rig();
  const hades = game(r, 'Hades');
  assert.equal((await r.post('/api/wishes', { gameId: 999 })).status, 404);
  await r.post('/api/wishes', { gameId: hades });
  await r.post('/api/wishes', { gameId: hades });
  assert.equal((await r.get('/api/wishes')).body.length, 1);
  assert.equal((await r.del(`/api/wishes/${hades}`)).status, 200);
  assert.deepEqual((await r.get('/api/wishes')).body, []);
});

test('envies : ajouter le jeu à sa bibliothèque retire l’envie', async () => {
  const r = rig();
  const hades = game(r, 'Hades');
  await r.post('/api/wishes', { gameId: hades });
  await own(r, hades);
  assert.deepEqual((await r.get('/api/wishes')).body, []);
});

test('envies : celles d’un non-membre n’apparaissent pas', async () => {
  const r = rig();
  r.as(9, 'Inconnu');
  await r.post('/api/wishes', { gameId: game(r, 'Hades') });
  r.as(1, 'Camille');
  assert.deepEqual((await r.get('/api/wishes')).body, []);
});

// ---- fil d'activité ----

test('activité : notes, avancement, ajouts et envies des potes, du plus récent au plus ancien, sans les miennes', async () => {
  const r = rig();
  const hades = game(r, 'Hades'), celeste = game(r, 'Celeste');
  await own(r, hades, { rating: 9 });
  r.as(2, 'Bob');
  const id = await own(r, hades);
  r.advance(HOUR * 2);
  await r.patch(`/api/entries/${id}`, { rating: 8.5 });
  r.advance(HOUR * 2);
  await r.patch(`/api/entries/${id}`, { progress: 'finished' });
  r.advance(HOUR * 2);
  await r.post('/api/wishes', { gameId: celeste });
  r.as(1, 'Camille');
  const feed = (await r.get('/api/activity')).body;
  assert.deepEqual(feed.map((a: any) => [a.pseudo, a.kind, a.value, a.game.name]), [
    ['Bob', 'wished', null, 'Celeste'],
    ['Bob', 'progress', 'finished', 'Hades'],
    ['Bob', 'rated', '8.5', 'Hades'],
    ['Bob', 'added', null, 'Hades'],
  ]);
});

test('activité : changer sa note plusieurs fois dans l’heure ne laisse que la dernière', async () => {
  const r = rig();
  r.as(2, 'Bob');
  const id = await own(r, game(r, 'Hades'));
  await r.patch(`/api/entries/${id}`, { rating: 5 });
  r.advance(60_000);
  await r.patch(`/api/entries/${id}`, { rating: 7 });
  r.as(1, 'Camille');
  const rated = (await r.get('/api/activity')).body.filter((a: any) => a.kind === 'rated');
  assert.deepEqual(rated.map((a: any) => a.value), ['7']);
});

test('activité : retirer une note ou supprimer la fiche retire ses lignes', async () => {
  const r = rig();
  r.as(2, 'Bob');
  const id = await own(r, game(r, 'Hades'), { rating: 5 });
  await r.patch(`/api/entries/${id}`, { rating: null });
  r.as(1, 'Camille');
  assert.deepEqual((await r.get('/api/activity')).body.map((a: any) => a.kind), ['added']);
  r.as(2, 'Bob');
  await r.del(`/api/entries/${id}`);
  r.as(1, 'Camille');
  assert.deepEqual((await r.get('/api/activity')).body, []);
});

test('activité : un import ne remplit pas le fil', async () => {
  const r = rig();
  const { ensureEntry, addOwnership } = await import('./library.ts');
  const { id } = ensureEntry(r.db, 2, game(r, 'Hades'), r.now());
  addOwnership(r.db, id, { platform: 'steam', source: 'steam', externalId: '1' });
  assert.deepEqual((await r.get('/api/activity')).body, []);
});

// ---- suggestions ----

test('suggestions : mes jeux jamais joués que des potes ont bien notés, les plus plébiscités d’abord', async () => {
  const r = rig();
  const hades = game(r, 'Hades'), celeste = game(r, 'Celeste'), meh = game(r, 'Bof'), played = game(r, 'Déjà joué'), notMine = game(r, 'Pas à moi');
  await own(r, hades); await own(r, celeste); await own(r, meh); await own(r, played, { played: true });
  r.as(2, 'Bob');
  await own(r, hades, { rating: 9 }); await own(r, celeste, { rating: 8 }); await own(r, meh, { rating: 6 }); await own(r, played, { rating: 10 }); await own(r, notMine, { rating: 10 });
  r.as(3, 'Alice');
  await own(r, celeste, { rating: 9.5 });
  r.as(1, 'Camille');
  const s = (await r.get('/api/suggestions')).body;
  assert.deepEqual(s.map((x: any) => [x.entry.game.name, x.fans.map((f: any) => `${f.pseudo} ${f.rating}`)]), [
    ['Celeste', ['Alice 9.5', 'Bob 8']],
    ['Hades', ['Bob 9']],
  ]);
});

test('suggestions : un jeu que je n’ai plus n’est pas proposé', async () => {
  const r = rig();
  const hades = game(r, 'Hades');
  const res = await r.post('/api/entries', { gameId: hades, platforms: [{ platform: 'steam', stillOwned: false }] });
  assert.equal(res.status, 200);
  r.as(2, 'Bob');
  await own(r, hades, { rating: 9 });
  r.as(1, 'Camille');
  assert.deepEqual((await r.get('/api/suggestions')).body, []);
});
