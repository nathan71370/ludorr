import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './apptest.ts';
import { gameById, upsertGame } from './games.ts';
import { fillSagas } from './sagas.ts';
import type { Igdb } from './types.ts';

const g = (r: ReturnType<typeof rig>, igdbId: number | null, name: string) => upsertGame(r.db, { igdbId, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, r.now());

test('sagas are asked once per game known to the game database, then served with the game', async () => {
  const asked: number[][] = [];
  const igdb = { sagas: async (ids: number[]) => { asked.push(ids); return new Map([[10, ['Dark Souls']]]); } } as unknown as Igdb;
  const r = rig({ igdb });
  const souls = g(r, 10, 'Dark Souls III');
  const other = g(r, 11, 'No saga');
  g(r, null, 'Custom game');
  assert.equal(await fillSagas(r.db, igdb, r.now()), 2);
  assert.deepEqual(asked, [[10, 11]]);
  assert.deepEqual(gameById(r.db, souls)?.sagas, ['Dark Souls']);
  assert.deepEqual(gameById(r.db, other)?.sagas, []);
  assert.equal(await fillSagas(r.db, igdb, r.now()), 0);
  const e = (await r.post('/api/entries', { gameId: souls, platforms: [{ platform: 'steam' }] })).body;
  assert.deepEqual(e.game.sagas, ['Dark Souls']);
});

test('a game database outage breaks nothing: the games are asked again later', async () => {
  const down = { sagas: async () => { throw new Error('down'); } } as unknown as Igdb;
  const r = rig({ igdb: down });
  g(r, 10, 'Dark Souls III');
  g(r, 11, 'Dark Souls II');
  assert.equal(await fillSagas(r.db, down, r.now()), 0);
  assert.equal((r.db.prepare('SELECT COUNT(*) AS n FROM games WHERE sagas_checked_at IS NOT NULL').get() as { n: number }).n, 0);
  const up = { sagas: async () => new Map([[10, ['Dark Souls']], [11, ['Dark Souls']]]) } as unknown as Igdb;
  assert.equal(await fillSagas(r.db, up, r.now()), 2);
});

test('without a game database nothing is asked', async () => {
  const r = rig();
  g(r, 10, 'Dark Souls III');
  assert.equal(await fillSagas(r.db, undefined, r.now()), 0);
});

test('a game fetched with its sagas is not asked again', async () => {
  const igdb = { sagas: async () => { throw new Error('should not be called'); } } as unknown as Igdb;
  const r = rig({ igdb });
  upsertGame(r.db, { igdbId: 10, name: 'Dark Souls III', coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null, sagas: [] }, r.now());
  assert.equal(await fillSagas(r.db, igdb, r.now()), 0);
});
