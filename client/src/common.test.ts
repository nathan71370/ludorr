import { describe, expect, test } from 'vitest';
import { commonGames, isMultiplayer, parseIds } from './common.ts';
import { parse } from './nav.ts';
import type { Entry } from './types.ts';

let nextEntry = 1;
function entry(gameId: number, name: string, o: { rating?: number; modes?: string[] } = {}): Entry {
  const rating = o.rating ?? null;
  return {
    id: nextEntry++,
    game: { id: gameId, igdbId: null, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: o.modes ?? [], summary: null },
    rating, review: null, played: rating !== null, progress: null, neverPlayed: rating === null,
    ownerships: [], createdAt: 0, updatedAt: 0, ratedAt: null,
  };
}
const names = (l: { mine: Entry }[]) => l.map((c) => c.mine.game.name);

describe('commonGames', () => {
  const mine = [entry(1, 'Astroneer', { rating: 6 }), entry(2, 'Grounded'), entry(3, 'Hades', { rating: 10 }), entry(4, 'Valheim')];
  const bob = [entry(1, 'Astroneer', { rating: 9 }), entry(2, 'Grounded', { rating: 9 }), entry(4, 'Valheim'), entry(9, 'Factorio')];
  const alice = [entry(2, 'Grounded', { rating: 7 }), entry(4, 'Valheim'), entry(3, 'Hades')];

  test('ne garde que les jeux présents chez moi et chez chaque personne choisie', () => {
    expect(names(commonGames(mine, [bob])).sort()).toEqual(['Astroneer', 'Grounded', 'Valheim']);
    expect(names(commonGames(mine, [bob, alice])).sort()).toEqual(['Grounded', 'Valheim']);
  });

  test('rend ma fiche et la moyenne des notes du groupe, sans compter ceux qui n’ont pas noté', () => {
    const c = commonGames(mine, [bob, alice]).find((x) => x.mine.game.id === 2)!;
    expect(c.mine).toBe(mine[1]);
    expect(c.average).toBe(8);
    expect(c.ratings).toEqual([null, 9, 7]);
  });

  test('trie par moyenne du groupe, les jeux sans note à la fin, par nom à égalité', () => {
    expect(names(commonGames(mine, [bob]))).toEqual(['Grounded', 'Astroneer', 'Valheim']);
  });

  test('sans personne choisie, il n’y a rien en commun', () => {
    expect(commonGames(mine, [])).toEqual([]);
  });
});

test('isMultiplayer : tout mode autre que le solo', () => {
  expect(isMultiplayer(entry(1, 'A', { modes: ['Single player'] }).game)).toBe(false);
  expect(isMultiplayer(entry(1, 'A', { modes: ['Single player', 'Co-operative'] }).game)).toBe(true);
  expect(isMultiplayer(entry(1, 'A').game)).toBe(false);
});

test('parseIds lit une liste d’identifiants sans doublon ni valeur invalide', () => {
  expect(parseIds('2,3,2,x,,-1,4.5')).toEqual([2, 3]);
  expect(parseIds(undefined)).toEqual([]);
});

describe('adresse des jeux en commun', () => {
  test('#/commun sans personne, puis avec des personnes et une fiche ouverte', () => {
    expect(parse('#/commun')).toEqual({ name: 'common', ids: [], game: undefined });
    expect(parse('#/commun/2,3')).toEqual({ name: 'common', ids: [2, 3], game: undefined });
    expect(parse('#/commun/2,3/jeu/14')).toEqual({ name: 'common', ids: [2, 3], game: 14 });
  });
});
