import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rig } from './apptest.ts';

async function add(r: ReturnType<typeof rig>, name: string, rating?: number) {
  const g = await r.post('/api/games/custom', { name });
  const e = await r.post('/api/entries', { gameId: g.body.gameId, platforms: [{ platform: 'steam' }] });
  if (rating !== undefined) await r.patch(`/api/entries/${e.body.id}`, { rating });
}

test('/api/members compte les jeux, les notes et la moyenne de chaque membre', async () => {
  const r = rig();
  await add(r, 'A', 8);
  await add(r, 'B', 5);
  await add(r, 'C');
  r.as(2, 'Bob');
  await add(r, 'A', 10);
  const res = await r.get('/api/members');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, [
    { userId: 3, pseudo: 'Alice', avatarUrl: null, games: 0, rated: 0, averageRating: null, wishes: 0 },
    { userId: 2, pseudo: 'Bob', avatarUrl: null, games: 1, rated: 1, averageRating: 10, wishes: 0 },
    { userId: 1, pseudo: 'Camille', avatarUrl: null, games: 3, rated: 2, averageRating: 6.5, wishes: 0 },
  ]);
});

test('/api/members ignore les fiches de ceux qui ne sont plus membres', async () => {
  const r = rig();
  r.as(9, 'Parti');
  await add(r, 'A', 3);
  r.as(1);
  const res = await r.get('/api/members');
  assert.deepEqual(res.body.map((m: { userId: number }) => m.userId).sort(), [1, 2, 3]);
});

test('/api/members répond 503 quand le service d’identité est en panne', async () => {
  const r = rig();
  r.setMembers(null);
  assert.equal((await r.get('/api/members')).status, 503);
});

test('la page est servie sans cache, les fichiers hachés en cache long', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ludorr-static-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Ludorr</title>');
  writeFileSync(join(dir, 'assets', 'index-abc123.js'), 'export {}');
  writeFileSync(join(dir, 'sw.js'), '// sw');
  const r = rig({ staticDir: dir });
  assert.equal((await r.get('/')).headers.get('cache-control'), 'no-cache');
  assert.equal((await r.get('/membres/2')).headers.get('cache-control'), 'no-cache');
  assert.equal((await r.get('/assets/index-abc123.js')).headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal((await r.get('/sw.js')).headers.get('cache-control'), 'no-cache');
});

test('les fichiers de la PWA se lisent sans session, pas la page', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ludorr-static-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html>');
  writeFileSync(join(dir, 'manifest.webmanifest'), '{}');
  const r = rig({ staticDir: dir });
  r.setAuth({ status: 'signedOut' });
  assert.equal((await r.get('/manifest.webmanifest')).status, 200);
  assert.notEqual((await r.get('/')).status, 200);
});
