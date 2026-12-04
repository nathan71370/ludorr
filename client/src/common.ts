import type { Entry, Game } from './types.ts';

/** Un jeu que tout le groupe a : ma fiche, et la note de chacun (moi d'abord, puis les personnes dans l'ordre donné). */
export type Common = { mine: Entry; ratings: (number | null)[]; average: number | null };

/**
 * Les jeux présents dans ma bibliothèque et dans celle de chaque personne choisie,
 * du mieux noté par le groupe au moins bien noté ; les jeux que personne n'a notés viennent à la fin.
 */
export function commonGames(mine: Entry[], others: Entry[][]): Common[] {
  if (!others.length) return [];
  const maps = others.map((l) => new Map(l.map((e) => [e.game.id, e])));
  const out: Common[] = [];
  for (const e of mine) {
    const theirs = maps.map((m) => m.get(e.game.id));
    if (theirs.some((t) => !t)) continue;
    const ratings = [e.rating, ...theirs.map((t) => t!.rating)];
    const given = ratings.filter((r): r is number => r !== null);
    out.push({ mine: e, ratings, average: given.length ? given.reduce((a, b) => a + b, 0) / given.length : null });
  }
  return out.sort((a, b) => {
    if (a.average !== b.average) {
      if (a.average === null) return 1;
      if (b.average === null) return -1;
      return b.average - a.average;
    }
    return a.mine.game.name.localeCompare(b.mine.game.name, 'fr', { sensitivity: 'base' });
  });
}

/** Un jeu auquel on peut jouer à plusieurs : il a un mode autre que le solo. */
export const isMultiplayer = (g: Pick<Game, 'modes'>): boolean => g.modes.some((m) => m !== 'Single player');

/** « 2,3 » → [2, 3] : identifiants entiers positifs, sans doublon. */
export function parseIds(raw: string | undefined): number[] {
  const ids = (raw ?? '').split(',').filter((s) => /^\d+$/.test(s)).map(Number).filter((n) => n > 0);
  return [...new Set(ids)];
}
