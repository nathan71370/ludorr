import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, T0, type Rig } from './apptest.ts';
import { upsertGame } from './games.ts';

const DAY = 86_400_000;
async function own(r: Rig, name = 'Hades') {
  const gameId = upsertGame(r.db, { igdbId: null, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, r.now());
  await r.post('/api/entries', { gameId, platforms: [{ platform: 'steam' }] });
}

test('en décembre, le bilan de l’année est annoncé une seule fois', async () => {
  const r = rig();
  await own(r);
  const first = (await r.get('/api/notifications')).body;
  assert.deepEqual(first.map((n: any) => [n.kind, n.value, n.read]), [['recap', '2026', false]]);
  r.advance(DAY);
  assert.equal((await r.get('/api/notifications')).body.length, 1);
});

test('lire ses notifications les marque comme lues, sans toucher à celles des autres', async () => {
  const r = rig();
  await own(r);
  r.as(2, 'Bob');
  await own(r, 'Celeste');
  await r.get('/api/notifications');
  r.as(1, 'Camille');
  await r.get('/api/notifications');
  assert.equal((await r.post('/api/notifications/read')).status, 200);
  assert.deepEqual((await r.get('/api/notifications')).body.map((n: any) => n.read), [true]);
  r.as(2, 'Bob');
  assert.deepEqual((await r.get('/api/notifications')).body.map((n: any) => n.read), [false]);
});

test('pas de bilan annoncé avant décembre, ni à un membre sans aucun jeu', async () => {
  const r = rig();
  assert.deepEqual((await r.get('/api/notifications')).body, []);
  const early = rig();
  early.advance(-10 * DAY);
  assert.equal(new Date(early.now()).getUTCMonth(), 10);
  await own(early);
  assert.deepEqual((await early.get('/api/notifications')).body, []);
  void T0;
});
