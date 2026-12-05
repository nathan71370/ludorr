import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, DAY, type Rig } from './apptest.ts';
import { upsertGame } from './games.ts';

const game = (r: Rig, name: string, genres: string[] = []): number => upsertGame(r.db, { igdbId: null, name, coverImageId: null, releaseDate: null, genres, themes: [], modes: [], summary: null }, r.now());
async function own(r: Rig, gameId: number, patch?: Record<string, unknown>): Promise<number> {
  const res = await r.post('/api/entries', { gameId, platforms: [{ platform: 'steam' }] });
  if (patch) await r.patch(`/api/entries/${res.body.id}`, patch);
  return res.body.id;
}

test('bilan de l’année : ce que j’ai ajouté, noté et terminé cette année-là, mes meilleurs jeux et mes genres', async () => {
  const r = rig(); // l'horloge démarre le 3 décembre 2026
  const old = await own(r, game(r, 'Vieux', ['Puzzle']));
  r.db.prepare('UPDATE entries SET created_at = ?, rating = 10, rated_at = ? WHERE id = ?').run(r.now() - 400 * DAY, r.now() - 400 * DAY, old);
  await own(r, game(r, 'Hades', ['Indie', 'Role-playing (RPG)']), { rating: 9 });
  const celeste = await own(r, game(r, 'Celeste', ['Indie', 'Platform']), { rating: 7.5 });
  await r.patch(`/api/entries/${celeste}`, { progress: 'finished' });
  await own(r, game(r, 'Pas touché'));
  const recap = (await r.get('/api/recap?year=2026')).body;
  assert.equal(recap.year, 2026);
  assert.deepEqual(recap.years, [2026, 2025]);
  assert.deepEqual(recap.totals, { added: 3, rated: 2, finished: 1, averageRating: 8.3 });
  assert.deepEqual(recap.best.map((e: any) => e.game.name), ['Hades', 'Celeste']);
  assert.deepEqual(recap.finished.map((e: any) => e.game.name), ['Celeste']);
  assert.deepEqual(recap.genres, [{ genre: 'Indie', games: 2 }, { genre: 'Platform', games: 1 }, { genre: 'Role-playing (RPG)', games: 1 }]);
  const before = (await r.get('/api/recap?year=2025')).body;
  assert.deepEqual(before.totals, { added: 1, rated: 1, finished: 0, averageRating: 10 });
});

test('bilan de l’année : le groupe, du plus actif au moins actif, et le jeu préféré du groupe', async () => {
  const r = rig();
  const hades = game(r, 'Hades'), celeste = game(r, 'Celeste');
  await own(r, hades, { rating: 9 });
  r.as(2, 'Bob');
  await own(r, hades, { rating: 8 }); await own(r, celeste, { rating: 10 });
  r.as(1, 'Camille');
  const recap = (await r.get('/api/recap?year=2026')).body;
  assert.deepEqual(recap.group.map((m: any) => [m.pseudo, m.rated, m.averageRating]), [['Bob', 2, 9], ['Camille', 1, 9]]);
  assert.deepEqual([recap.groupFavorite.game.name, recap.groupFavorite.averageRating, recap.groupFavorite.raters], ['Hades', 8.5, 2]);
});

test('bilan de l’année : sans année, l’année en cours ; une année farfelue est refusée', async () => {
  const r = rig();
  assert.equal((await r.get('/api/recap')).body.year, 2026);
  assert.equal((await r.get('/api/recap?year=abc')).status, 400);
});
