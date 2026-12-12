import type { Hono } from 'hono';
import { body, type Ctx } from './app.ts';
import { viewerOf } from './auth.ts';
import { interpreterOf } from './llmkey.ts';
import { fold, KEYWORD_GENRES, KEYWORD_THEMES, keywordInterpreter, sanitizeFilters } from './interpret.ts';
import { libraryOf } from './library.ts';
import type { PlatformId } from './platforms.ts';
import type { Entry, PickFilters, PickResult, Vocabulary } from './types.ts';

/** « Multijoueur » couvre tout ce qui se joue à plusieurs. */
const MULTI = ['Multiplayer', 'Co-operative', 'Split screen', 'Massively Multiplayer Online (MMO)', 'Battle Royale'];
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export function matches(e: Entry, f: PickFilters): boolean {
  const mustOwn = f.stillOwned !== false;
  const owned = mustOwn ? e.ownerships.filter((o) => o.stillOwned) : e.ownerships;
  if (mustOwn && !owned.length) return false;
  if (f.platforms?.length && !owned.some((o) => f.platforms!.includes(o.platform))) return false;
  if (f.genres?.length && !e.game.genres.some((g) => f.genres!.includes(g))) return false;
  if (f.themes?.length && !e.game.themes.some((t) => f.themes!.includes(t))) return false;
  if (f.modes?.length) {
    const wanted = f.modes.includes('Multiplayer') ? [...f.modes, ...MULTI] : f.modes;
    if (!e.game.modes.some((m) => wanted.includes(m))) return false;
  }
  if (f.played === 'never' && !e.neverPlayed) return false;
  if (f.played === 'played' && !e.played) return false;
  if (f.progress && e.progress !== f.progress) return false;
  if (f.rated !== undefined && (e.rating !== null) !== f.rated) return false;
  if (f.minRating !== undefined && (e.rating === null || e.rating < f.minRating)) return false;
  if (f.releasedAfter && (e.game.releaseDate === null || e.game.releaseDate < day(f.releasedAfter))) return false;
  if (f.releasedBefore && (e.game.releaseDate === null || e.game.releaseDate > day(f.releasedBefore))) return false;
  if (f.maxPlaytimeMinutes !== undefined && e.ownerships.reduce((n, o) => n + (o.playtimeMinutes ?? 0), 0) > f.maxPlaytimeMinutes) return false;
  const ttb = e.game.timeToBeatMinutes ?? null;
  if (f.maxTimeToBeatMinutes !== undefined && (ttb === null || ttb > f.maxTimeToBeatMinutes)) return false;
  if (f.minTimeToBeatMinutes !== undefined && (ttb === null || ttb < f.minTimeToBeatMinutes)) return false;
  if (f.text && !fold(`${e.game.name} ${e.game.summary ?? ''}`).includes(fold(f.text))) return false;
  return true;
}

/**
 * Tire un jeu au hasard parmi ceux de la bibliothèque qui passent les filtres.
 * Sans candidat, `loosen` nomme le filtre dont le retrait en libère le plus.
 */
export function pickGame(library: Entry[], filters: PickFilters, exclude: number[], random: () => number): Pick<PickResult, 'entry' | 'candidates' | 'loosen'> {
  const all = library.filter((e) => matches(e, filters));
  const pool = all.filter((e) => !exclude.includes(e.id));
  if (pool.length) return { entry: pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))], candidates: all.length, loosen: null };
  if (all.length) return { entry: null, candidates: all.length, loosen: null };
  let best: { key: keyof PickFilters; n: number } | null = null;
  const keys = [...(Object.keys(filters) as (keyof PickFilters)[]).filter((k) => k !== 'stillOwned'), 'stillOwned' as const];
  for (const key of keys) {
    if (key === 'stillOwned' && filters.stillOwned === false) continue;
    const without: PickFilters = { ...filters, [key]: key === 'stillOwned' ? false : undefined };
    const n = library.filter((e) => matches(e, without)).length;
    if (n > 0 && (!best || n > best.n)) best = { key, n };
  }
  return { entry: null, candidates: 0, loosen: best?.key ?? null };
}

export function vocabularyOf(library: Entry[]): Vocabulary {
  const uniq = <T,>(l: T[]) => [...new Set(l)];
  return {
    genres: uniq(library.flatMap((e) => e.game.genres)),
    themes: uniq(library.flatMap((e) => e.game.themes)),
    modes: uniq(library.flatMap((e) => e.game.modes)),
    platforms: uniq(library.flatMap((e) => e.ownerships.map((o) => o.platform as PlatformId))),
  };
}

export function registerPick(app: Hono, ctx: Ctx): void {
  app.get('/api/pick/vocabulary', (c) => c.json(vocabularyOf(libraryOf(ctx.db, viewerOf(c).userId))));

  app.post('/api/pick', async (c) => {
    const b = await body(c);
    const library = libraryOf(ctx.db, viewerOf(c).userId);
    const vocab = vocabularyOf(library);
    const today = new Date(ctx.now()).toISOString().slice(0, 10);
    const sentence = typeof b.sentence === 'string' ? b.sentence.trim().slice(0, 300) : '';
    let source: PickResult['source'] = 'manual';
    let raw: unknown = b.filters;
    if (!b.filters && sentence) {
      source = 'keywords';
      const interpreter = interpreterOf(ctx, viewerOf(c).userId);
      if (interpreter) {
        try {
          raw = await interpreter.interpret(sentence, vocab, today);
          source = 'llm';
        } catch (err) {
          console.warn('[ludorr] LLM indisponible, repli sur les mots-clés :', err instanceof Error ? err.message : err);
        }
      }
      // Une réponse du LLM dont il ne reste rien de valide ne vaut pas mieux qu'une panne.
      if (source === 'llm' && !Object.keys(sanitizeFilters(raw, vocab)).length) source = 'keywords';
      if (source === 'keywords') raw = await keywordInterpreter.interpret(sentence, vocab, today);
    }
    // Un genre reconnu par les mots-clés mais absent de la bibliothèque reste un critère : il ne donnera aucun candidat, pas un jeu au hasard.
    const filters = sanitizeFilters(raw, source === 'keywords' ? { ...vocab, genres: [...vocab.genres, ...KEYWORD_GENRES], themes: [...vocab.themes, ...KEYWORD_THEMES] } : vocab);
    const exclude = Array.isArray(b.exclude) ? b.exclude.filter((x): x is number => Number.isInteger(x)).slice(0, 5000) : [];
    const result: PickResult = { ...pickGame(library, filters, exclude, ctx.random), filters, source };
    return c.json(result);
  });
}
