import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './apptest.ts';
import { gameById, upsertGame } from './games.ts';

const base = { igdbId: 10, name: 'Dark Souls', coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null };
const checked = (r: ReturnType<typeof rig>) => (r.db.prepare('SELECT sagas_checked_at AS c FROM games WHERE igdb_id = 10').get() as { c: number | null }).c;

test('a game saved with its sagas keeps them and counts as checked', () => {
  const r = rig();
  const id = upsertGame(r.db, { ...base, sagas: ['Dark Souls'] }, 1000);
  assert.deepEqual(gameById(r.db, id)?.sagas, ['Dark Souls']);
  assert.equal(checked(r), 1000);
});

test('saving a game again without sagas does not wipe the ones it has', () => {
  const r = rig();
  const id = upsertGame(r.db, { ...base, sagas: ['Dark Souls'] }, 1000);
  upsertGame(r.db, base, 2000);
  assert.deepEqual(gameById(r.db, id)?.sagas, ['Dark Souls']);
  assert.equal(checked(r), 1000);
});

test('a game never asked has no sagas and is not checked', () => {
  const r = rig();
  const id = upsertGame(r.db, base, 1000);
  assert.deepEqual(gameById(r.db, id)?.sagas, []);
  assert.equal(checked(r), null);
});

test('an unreadable sagas column reads as no saga', () => {
  const r = rig();
  const id = upsertGame(r.db, base, 1000);
  r.db.prepare("UPDATE games SET sagas = 'oops' WHERE id = ?").run(id);
  assert.deepEqual(gameById(r.db, id)?.sagas, []);
});
