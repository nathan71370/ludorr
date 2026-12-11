import { describe, expect, test } from 'vitest';
import { applyView, DEFAULT_FILTERS, fold, toRate, type Filters } from './libraryView.ts';
import { createLibraryStore } from './store.ts';
import type { Entry, Ownership } from './types.ts';
import { setLang } from './i18n.ts';

// These tests read French texts; outside a browser the language defaults to English.
setLang('fr');

let nextId = 1;
function entry(name: string, o: Partial<Entry> & { genres?: string[]; platforms?: string[]; year?: number; minutes?: number; gone?: boolean } = {}): Entry {
  const ownerships: Ownership[] = (o.platforms ?? ['steam']).map((platform) => ({ platform: platform as Ownership['platform'], source: 'manual', stillOwned: !o.gone, physical: false, playtimeMinutes: o.minutes ?? null, lastPlayedAt: null }));
  const rating = o.rating ?? null;
  const played = o.played ?? (rating !== null || (o.minutes ?? 0) > 0);
  const id = nextId++;
  return {
    id,
    game: { id, igdbId: null, name, coverImageId: null, releaseDate: o.year ? Date.UTC(o.year, 0, 1) : null, genres: o.genres ?? [], themes: [], modes: [], summary: null },
    rating, review: o.review ?? null, played, neverPlayed: !played && rating === null && !o.review,
    progress: o.progress ?? null,
    ownerships, createdAt: o.createdAt ?? id, updatedAt: 0, ratedAt: null,
  };
}
const names = (l: Entry[]) => l.map((e) => e.game.name);
const f = (p: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...p });

const LIB = [
  entry('Pokémon Platine', { platforms: ['dsi'], genres: ['Role-playing (RPG)'], rating: 8, year: 2008, gone: true }),
  entry('Hades', { genres: ['Role-playing (RPG)', 'Indie'], rating: 9.5, year: 2020, minutes: 3000 }),
  entry('Factorio', { genres: ['Simulator'], year: 2020, minutes: 120 }),
  entry('Planet Zoo', { genres: ['Simulator'], year: 2019 }),
  entry('Astro Bot', { platforms: ['ps5'], genres: ['Platform'], year: 2024, played: true }),
];

describe('fold', () => {
  test('ignore la casse et les accents', () => expect(fold('Pokémon  PLATINE')).toBe('pokemon platine'));
});

describe('applyView', () => {
  test('sans filtre : tout, par nom', () => expect(names(applyView(LIB, DEFAULT_FILTERS, 'name'))).toEqual(['Astro Bot', 'Factorio', 'Hades', 'Planet Zoo', 'Pokémon Platine']));
  test('la recherche ignore les accents', () => expect(names(applyView(LIB, f({ q: 'pokemon' }), 'name'))).toEqual(['Pokémon Platine']));
  test('plateforme, genre et statut se combinent', () => {
    expect(names(applyView(LIB, f({ platforms: ['steam'], genres: ['Simulator'], status: 'never' }), 'name'))).toEqual(['Planet Zoo']);
  });
  test('l’avancement : un ou plusieurs états', () => {
    const lib = [entry('A', { progress: 'playing' }), entry('B', { progress: 'finished' }), entry('C')];
    expect(names(applyView(lib, f({ progress: ['playing'] }), 'name'))).toEqual(['A']);
    expect(names(applyView(lib, f({ progress: ['playing', 'finished'] }), 'name'))).toEqual(['A', 'B']);
  });
  test('plusieurs plateformes : l’une ou l’autre', () => expect(names(applyView(LIB, f({ platforms: ['dsi', 'ps5'] }), 'name'))).toEqual(['Astro Bot', 'Pokémon Platine']));
  test('statut « noté »', () => expect(names(applyView(LIB, f({ status: 'rated' }), 'name'))).toEqual(['Hades', 'Pokémon Platine']));
  test('statut « joué » inclut les jeux joués sans note', () => expect(names(applyView(LIB, f({ status: 'played' }), 'name'))).toEqual(['Astro Bot', 'Factorio', 'Hades', 'Pokémon Platine']));
  test('« plus possédé » et « possédé »', () => {
    expect(names(applyView(LIB, f({ owned: 'gone' }), 'name'))).toEqual(['Pokémon Platine']);
    expect(applyView(LIB, f({ owned: 'owned' }), 'name')).toHaveLength(4);
  });
  test('tri par note : les mieux notés d’abord, les sans-note à la fin', () => expect(names(applyView(LIB, DEFAULT_FILTERS, 'rating')).slice(0, 2)).toEqual(['Hades', 'Pokémon Platine']));
  test('tri par sortie : le plus récent d’abord', () => expect(names(applyView(LIB, DEFAULT_FILTERS, 'release'))[0]).toBe('Astro Bot'));
  test('tri par temps de jeu', () => expect(names(applyView(LIB, DEFAULT_FILTERS, 'playtime')).slice(0, 2)).toEqual(['Hades', 'Factorio']));
  test('tri par ajout : le dernier ajouté d’abord', () => expect(names(applyView(LIB, DEFAULT_FILTERS, 'added'))[0]).toBe('Astro Bot'));
});

describe('toRate', () => {
  test('les jeux joués sans note', () => expect(names(toRate(LIB))).toEqual(['Astro Bot', 'Factorio']));
});

describe('store', () => {
  const api = (over: Record<string, unknown> = {}) => ({
    library: async () => LIB,
    patchEntry: async (id: number, patch: Partial<Entry>) => ({ ...LIB.find((e) => e.id === id)!, ...patch, played: true, neverPlayed: false }),
    ...over,
  });

  test('charger remplit la bibliothèque', async () => {
    const s = createLibraryStore(api() as never);
    await s.getState().load();
    expect(s.getState().library).toHaveLength(5);
  });

  test('noter s’affiche tout de suite puis prend la réponse du serveur', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const s = createLibraryStore(api({ patchEntry: async (_id: number, patch: Partial<Entry>) => { await gate; return { ...LIB[3], ...patch, played: true, neverPlayed: false }; } }) as never);
    await s.getState().load();
    const p = s.getState().update(LIB[3].id, { rating: 7 });
    expect(s.getState().library.find((e) => e.id === LIB[3].id)!.rating).toBe(7);
    release();
    await p;
    expect(s.getState().library.find((e) => e.id === LIB[3].id)!.played).toBe(true);
  });

  test('si l’enregistrement échoue, la note revient et l’erreur est signalée', async () => {
    const s = createLibraryStore(api({ patchEntry: async () => { throw new Error('réseau'); } }) as never);
    await s.getState().load();
    await s.getState().update(LIB[1].id, { rating: 2 });
    expect(s.getState().library.find((e) => e.id === LIB[1].id)!.rating).toBe(9.5);
    expect(s.getState().error).toMatch(/enregistr/i);
  });
});

describe('ordre des plateformes', () => {
  test('les plateformes d’une fiche sortent toujours dans le même ordre, quel que soit l’ordre d’ajout', async () => {
    const { ownershipsInOrder } = await import('./libraryView.ts');
    const a = entry('A', { platforms: ['switch', 'xbox_pc', 'steam', 'ps5'] });
    const b = entry('B', { platforms: ['ps5', 'steam', 'xbox_pc', 'switch'] });
    expect(ownershipsInOrder(a).map((o) => o.platform)).toEqual(['steam', 'xbox_pc', 'ps5', 'switch']);
    expect(ownershipsInOrder(b).map((o) => o.platform)).toEqual(['steam', 'xbox_pc', 'ps5', 'switch']);
  });
});
