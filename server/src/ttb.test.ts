import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './apptest.ts';
import { upsertGame } from './games.ts';
import { fillTimeToBeat } from './ttb.ts';
import type { Igdb } from './types.ts';

const g = (r: ReturnType<typeof rig>, igdbId: number | null, name: string) => upsertGame(r.db, { igdbId, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, r.now());

test('la durée pour finir est demandée une fois par jeu connu de la base, puis servie avec la fiche', async () => {
  const asked: number[][] = [];
  const igdb = { timeToBeat: async (ids: number[]) => { asked.push(ids); return new Map([[10, 720]]); } } as unknown as Igdb;
  const r = rig({ igdb });
  const hades = g(r, 10, 'Hades');
  g(r, 11, 'Inconnu des durées');
  g(r, null, 'Hors base');
  assert.equal(await fillTimeToBeat(r.db, igdb, r.now()), 2);
  assert.deepEqual(asked, [[10, 11]]);
  assert.equal(await fillTimeToBeat(r.db, igdb, r.now()), 0);
  const e = (await r.post('/api/entries', { gameId: hades, platforms: [{ platform: 'steam' }] })).body;
  assert.equal(e.game.timeToBeatMinutes, 720);
});

test('une panne de la base de jeux ne casse rien : on réessaiera', async () => {
  const igdb = { timeToBeat: async () => { throw new Error('panne'); } } as unknown as Igdb;
  const r = rig({ igdb });
  g(r, 10, 'Hades');
  assert.equal(await fillTimeToBeat(r.db, igdb, r.now()), 0);
  assert.equal((r.db.prepare('SELECT ttb_checked_at AS c FROM games').get() as { c: number | null }).c, null);
});
