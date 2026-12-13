import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, rig, type Rig } from './apptest.ts';
import { gameById, upsertGame } from './games.ts';
import { announceReleases, refreshReleaseDates } from './releases.ts';
import type { Igdb, IgdbGame } from './types.ts';

const game = (r: Rig, name: string, releaseDate: number | null, igdbId: number | null = null) =>
  upsertGame(r.db, { igdbId, name, coverImageId: null, releaseDate, genres: [], themes: [], modes: [], summary: null }, r.now());
const releases = async (r: Rig) => (await r.get('/api/notifications')).body.filter((n: any) => n.kind === 'release').map((n: any) => [n.value, n.data.game, n.read]);

test('a wished game is announced the day it comes out, once, and not before', async () => {
  const r = rig();
  const id = game(r, 'Hades III', r.now() + 2 * DAY);
  await r.post('/api/wishes', { gameId: id });
  assert.deepEqual(await releases(r), []);
  r.advance(DAY);
  assert.deepEqual(await releases(r), []);
  r.advance(DAY);
  assert.deepEqual(await releases(r), [[String(id), 'Hades III', false]]);
  r.advance(DAY);
  announceReleases(r.ctx);
  assert.equal((await releases(r)).length, 1);
});

test('nothing is announced for a game wished after its release, a game without a date, or someone else’s wish', async () => {
  const r = rig();
  await r.post('/api/wishes', { gameId: game(r, 'Out yesterday', r.now() - DAY) });
  await r.post('/api/wishes', { gameId: game(r, 'No date', null) });
  const soon = game(r, 'Soon', r.now() + DAY);
  r.as(2, 'Bob');
  await r.post('/api/wishes', { gameId: soon });
  r.advance(DAY);
  announceReleases(r.ctx);
  assert.deepEqual(await releases(r), [[String(soon), 'Soon', false]]);
  r.as(1, 'Camille');
  assert.deepEqual(await releases(r), []);
});

test('a release missed by more than three days is not announced late', async () => {
  const r = rig();
  await r.post('/api/wishes', { gameId: game(r, 'Old news', r.now() + DAY) });
  r.advance(5 * DAY);
  assert.deepEqual(await releases(r), []);
});

test('the release dates of unreleased wished games are read again, the others are left alone', async () => {
  const asked: number[][] = [];
  const r = rig();
  const fresh = (igdbId: number, name: string, releaseDate: number | null): IgdbGame => ({ igdbId, name, coverImageId: 'c1', releaseDate, genres: [], themes: [], modes: [], summary: null, sagas: [], platformHints: [] });
  const igdb = { byIds: async (ids: number[]) => { asked.push(ids); return [fresh(10, 'Delayed', r.now() + 30 * DAY), fresh(11, 'Dated at last', r.now() + 9 * DAY)]; } } as unknown as Igdb;
  const delayed = game(r, 'Delayed', r.now() + 2 * DAY, 10);
  const undated = game(r, 'Dated at last', null, 11);
  const out = game(r, 'Out long ago', r.now() - 400 * DAY, 12);
  const custom = game(r, 'Custom', r.now() + 20 * DAY);
  game(r, 'Not wished', r.now() + DAY, 13);
  for (const id of [delayed, undated, out, custom]) await r.post('/api/wishes', { gameId: id });
  assert.equal(await refreshReleaseDates(r.db, igdb, r.now()), 2);
  assert.deepEqual(asked, [[10, 11]]);
  assert.equal(gameById(r.db, delayed)?.releaseDate, r.now() + 30 * DAY);
  assert.equal(gameById(r.db, undated)?.releaseDate, r.now() + 9 * DAY);
  // The delayed game is not announced on its old date.
  r.advance(2 * DAY);
  assert.deepEqual(await releases(r), []);
});

test('a game database outage, or none at all, leaves the dates as they are', async () => {
  const r = rig();
  const id = game(r, 'Soon', r.now() + DAY, 10);
  await r.post('/api/wishes', { gameId: id });
  const down = { byIds: async () => { throw new Error('down'); } } as unknown as Igdb;
  assert.equal(await refreshReleaseDates(r.db, down, r.now()), 0);
  assert.equal(await refreshReleaseDates(r.db, undefined, r.now()), 0);
  assert.equal(gameById(r.db, id)?.releaseDate, r.now() + DAY);
});
