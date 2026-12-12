import { expect, test } from 'vitest';
import { applyView, DEFAULT_FILTERS, sagasOf } from './libraryView.ts';
import type { Entry } from './types.ts';

let next = 1;
function entry(name: string, sagas?: string[]): Entry {
  const id = next++;
  return {
    id,
    game: { id, igdbId: null, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null, ...(sagas ? { sagas } : {}) },
    rating: null, review: null, played: false, progress: null, neverPlayed: true,
    ownerships: [], createdAt: 0, updatedAt: 0, ratedAt: null,
  };
}

const library = [
  entry('Super Mario Bros.', ['Super Mario', 'Mario']),
  entry('Super Mario Odyssey', ['Super Mario', 'Mario']),
  entry('Mario Kart 8', ['Mario Kart', 'Mario']),
  entry('Mario Kart World', ['Mario Kart', 'Mario']),
  entry('Dark Souls III', ['Dark Souls']),
  entry('Celeste'),
];
const names = (sagas: string[]) => applyView(library, { ...DEFAULT_FILTERS, sagas }, 'name').map((e) => e.game.name);

test('the offered sagas are those carried by at least two games, by name, with their count', () => {
  expect(sagasOf(library)).toEqual([{ name: 'Mario', count: 4 }, { name: 'Mario Kart', count: 2 }, { name: 'Super Mario', count: 2 }]);
});

test('a saga only keeps its own games: Super Mario Bros. is not a Mario Kart', () => {
  expect(names(['Mario Kart'])).toEqual(['Mario Kart 8', 'Mario Kart World']);
});

test('several sagas keep the games of any of them', () => {
  expect(names(['Mario Kart', 'Super Mario'])).toEqual(['Mario Kart 8', 'Mario Kart World', 'Super Mario Bros.', 'Super Mario Odyssey']);
});

test('a chosen saga that is not offered still filters', () => {
  expect(names(['Dark Souls'])).toEqual(['Dark Souls III']);
  expect(names(['Zelda'])).toEqual([]);
});

test('no chosen saga keeps everything, games without sagas included', () => {
  expect(names([])).toHaveLength(6);
});
