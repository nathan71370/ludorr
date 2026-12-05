import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './apptest.ts';
import { computeStats } from './stats.ts';
import type { Entry, Ownership } from './types.ts';

let n = 1;
function e(o: { genres?: string[]; modes?: string[]; rating?: number; ratedAt?: number; platforms?: string[]; minutes?: number; year?: number; gone?: boolean; played?: boolean; progress?: Entry['progress'] } = {}): Entry {
  const id = n++;
  const ownerships: Ownership[] = (o.platforms ?? ['steam']).map((platform, i) => ({ platform: platform as Ownership['platform'], source: 'manual', stillOwned: !o.gone, physical: false, playtimeMinutes: i === 0 ? o.minutes ?? null : null, lastPlayedAt: null }));
  const rating = o.rating ?? null;
  const played = o.played ?? (rating !== null || (o.minutes ?? 0) > 0);
  return { id, game: { id, igdbId: null, name: `Jeu ${id}`, coverImageId: null, releaseDate: o.year ? Date.UTC(o.year, 5, 1) : null, genres: o.genres ?? [], themes: [], modes: o.modes ?? [], summary: null }, progress: o.progress ?? null, rating, review: null, played, neverPlayed: !played, ownerships, createdAt: 0, updatedAt: 0, ratedAt: o.ratedAt ?? null };
}

test('bibliothèque vide : des zéros, pas d’erreur', () => {
  const s = computeStats([]);
  assert.deepEqual(s.totals, { games: 0, played: 0, rated: 0, neverPlayed: 0, notOwnedAnymore: 0, averageRating: null, steamHours: 0 });
  assert.deepEqual(s.byGenre, []);
  assert.deepEqual(s.favoriteGenres, []);
  assert.deepEqual(s.top, []);
  assert.equal(s.ratingHistogram.length, 11);
});

test('les totaux', () => {
  const s = computeStats([e({ rating: 8, minutes: 120 }), e({ rating: 6 }), e({ minutes: 60 }), e(), e({ gone: true })]);
  assert.deepEqual(s.totals, { games: 5, played: 3, rated: 2, neverPlayed: 2, notOwnedAnymore: 1, averageRating: 7, steamHours: 3 });
});

test('un jeu sur deux plateformes compte une fois au total, une fois par plateforme', () => {
  const s = computeStats([e({ platforms: ['steam', 'ps5'] }), e({ platforms: ['ps5'] })]);
  assert.equal(s.totals.games, 2);
  assert.deepEqual(s.byPlatform, [{ platform: 'ps5', games: 2 }, { platform: 'steam', games: 1 }]);
});

test('par genre : triés par nombre de jeux joués', () => {
  const s = computeStats([e({ genres: ['RPG'], rating: 8 }), e({ genres: ['RPG'] }), e({ genres: ['Sim'], rating: 6 }), e({ genres: ['Sim'], rating: 7 }), e({ genres: ['Sim', 'RPG'], minutes: 5 })]);
  assert.deepEqual(s.byGenre, [
    { genre: 'Sim', games: 3, played: 3, rated: 2, averageRating: 6.5 },
    { genre: 'RPG', games: 3, played: 2, rated: 1, averageRating: 8 },
  ]);
});

test('genres préférés : au moins 3 jeux notés, et la régularité bat le coup d’éclat', () => {
  const s = computeStats([
    ...[9, 9, 9].map((rating) => e({ genres: ['Régulier'], rating })),
    ...[10, 10, 2].map((rating) => e({ genres: ['Inégal'], rating })),
    ...[10, 10].map((rating) => e({ genres: ['Trop peu'], rating })),
  ]);
  assert.deepEqual(s.favoriteGenres.map((g) => g.genre), ['Régulier', 'Inégal']);
  assert.equal(s.favoriteGenres[0].averageRating, 9);
  assert.equal(s.favoriteGenres[0].rated, 3);
});

test('histogramme : onze cases, les demi-points rangés à l’entier du dessous', () => {
  const s = computeStats([e({ rating: 7.5 }), e({ rating: 7 }), e({ rating: 10 }), e({ rating: 0.5 })]);
  assert.deepEqual(s.ratingHistogram.filter((b) => b.count).map((b) => [b.rating, b.count]), [[0, 1], [7, 2], [10, 1]]);
});

test('par année de sortie et par mode', () => {
  const s = computeStats([e({ year: 2020, modes: ['Multiplayer'] }), e({ year: 2020 }), e({ year: 2011, modes: ['Multiplayer', 'Single player'] }), e()]);
  assert.deepEqual(s.byReleaseYear, [{ year: 2011, games: 1 }, { year: 2020, games: 2 }]);
  assert.deepEqual(s.byMode, [{ mode: 'Multiplayer', games: 2 }, { mode: 'Single player', games: 1 }]);
});

test('top 10 : les mieux notés, à égalité le plus récemment noté', () => {
  const list = [e({ rating: 9, ratedAt: 1 }), e({ rating: 9, ratedAt: 5 }), e({ rating: 10, ratedAt: 0 }), ...Array.from({ length: 12 }, () => e({ rating: 5 })), e()];
  const s = computeStats(list);
  assert.equal(s.top.length, 10);
  assert.deepEqual(s.top.slice(0, 3).map((x) => x.id), [list[2].id, list[1].id, list[0].id]);
});

test('/api/stats : les miennes, celles d’un membre, pas celles d’un inconnu', async () => {
  const r = rig();
  r.db.prepare("INSERT INTO games (name, fetched_at) VALUES ('Hades', 0)").run();
  r.as(2, 'Bob');
  await r.post('/api/entries', { gameId: 1, platforms: [{ platform: 'steam' }] });
  r.as(1, 'Camille');
  assert.equal((await r.get('/api/stats')).body.totals.games, 0);
  assert.equal((await r.get('/api/stats?user=2')).body.totals.games, 1);
  assert.equal((await r.get('/api/stats?user=99')).status, 404);
});

test('par avancement : dans l’ordre en cours, terminé, abandonné, à faire, sans les états vides', () => {
  const s = computeStats([e({ progress: 'finished' }), e({ progress: 'finished' }), e({ progress: 'backlog' }), e({ progress: 'playing' }), e()]);
  assert.deepEqual(s.byProgress, [{ progress: 'playing', games: 1 }, { progress: 'finished', games: 2 }, { progress: 'backlog', games: 1 }]);
});
