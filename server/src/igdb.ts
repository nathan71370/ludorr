// Client IGDB (https://api-docs.igdb.com/). Jeton d'application Twitch, 4 requêtes par seconde au plus.
import type { PlatformId } from './platforms.ts';
import type { Igdb, IgdbGame } from './types.ts';

export class IgdbUnavailableError extends Error {}

const API = 'https://api.igdb.com/v4';
const FIELDS = 'fields name, cover.image_id, first_release_date, genres.name, themes.name, game_modes.name, summary, platforms, collections.name, franchises.name, franchise.name;';
const SAGA_FIELDS = 'fields collections.name, franchises.name, franchise.name;';
/** Écart entre deux appels : un peu plus de 250 ms, pour rester sous 4 par seconde. */
const SPACING_MS = 260;
const STEAM_SOURCE = 1;

/** Plateformes IGDB → les nôtres, pour présélectionner à l'ajout. Simple indice : le membre choisit. */
const PLATFORM_HINTS: Record<number, PlatformId> = {
  6: 'pc_other', 169: 'xbox_series', 49: 'xbox_one', 12: 'xbox_360', 11: 'xbox',
  167: 'ps5', 48: 'ps4', 9: 'ps3', 8: 'ps2', 7: 'ps1', 46: 'ps_vita', 38: 'psp',
  508: 'switch2', 130: 'switch', 41: 'wii_u', 5: 'wii', 21: 'gamecube', 4: 'n64', 19: 'snes', 18: 'nes',
  37: 'n3ds', 159: 'dsi', 20: 'ds', 24: 'gba', 22: 'gbc', 33: 'gb',
  23: 'dreamcast', 32: 'saturn', 29: 'megadrive', 64: 'master_system', 35: 'game_gear',
  384: 'quest', 386: 'quest', 471: 'quest', 39: 'ios', 34: 'android',
};

type RawSagas = { collections?: { name?: string }[]; franchises?: { name?: string }[]; franchise?: { name?: string } };
type Raw = RawSagas & { id: number; name?: string; cover?: { image_id?: string }; first_release_date?: number; genres?: { name: string }[]; themes?: { name: string }[]; game_modes?: { name: string }[]; summary?: string; platforms?: number[] };

/**
 * The sagas of a game: its series, then its franchises, as the game database attaches them to this very game.
 * Same name written twice (case, accents) is kept once, first spelling wins. Nothing is guessed from titles.
 */
export function sagaNames(r: RawSagas): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of [...(r.collections ?? []), ...(r.franchises ?? []), ...(r.franchise ? [r.franchise] : [])]) {
    const name = typeof x?.name === 'string' ? x.name.replace(/\s+/g, ' ').trim() : '';
    const key = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

function toGame(r: Raw): IgdbGame {
  const names = (l?: { name: string }[]) => (l ?? []).map((x) => x.name).filter(Boolean);
  return {
    igdbId: r.id,
    name: r.name ?? `Jeu ${r.id}`,
    coverImageId: r.cover?.image_id ?? null,
    releaseDate: typeof r.first_release_date === 'number' ? r.first_release_date * 1000 : null,
    genres: names(r.genres),
    themes: names(r.themes),
    modes: names(r.game_modes),
    summary: r.summary ?? null,
    sagas: sagaNames(r),
    platformHints: [...new Set((r.platforms ?? []).flatMap((p) => (PLATFORM_HINTS[p] ? [PLATFORM_HINTS[p]] : [])))],
  };
}

const chunks = <T,>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
/** Une chaîne sûre à mettre entre guillemets dans une requête IGDB. */
const quote = (s: string) => s.replace(/["\\;]/g, ' ').replace(/\s+/g, ' ').trim();

export interface IgdbOptions {
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export function createIgdb({ clientId, clientSecret, fetch: f = fetch, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: IgdbOptions): Igdb {
  let token: { value: string; expiresAt: number } | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let lastCall = -Infinity;

  async function bearer(): Promise<string> {
    if (token && now() < token.expiresAt - 60_000) return token.value;
    const res = await f(`https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}&grant_type=client_credentials`, { method: 'POST' });
    if (!res.ok) throw new IgdbUnavailableError(`Twitch a refusé les identifiants IGDB (${res.status})`);
    const data = (await res.json()) as { access_token: string; expires_in: number };
    token = { value: data.access_token, expiresAt: now() + data.expires_in * 1000 };
    return token.value;
  }

  async function once(endpoint: string, query: string): Promise<Response> {
    const wait = lastCall + SPACING_MS - now();
    if (wait > 0) await sleep(wait);
    lastCall = now();
    return f(`${API}/${endpoint}`, { method: 'POST', headers: { 'Client-ID': clientId, Authorization: `Bearer ${await bearer()}`, Accept: 'application/json' }, body: query });
  }

  /** Les appels passent un par un : c'est ce qui garantit le débit. */
  function post<T>(endpoint: string, query: string): Promise<T[]> {
    const run = async (): Promise<T[]> => {
      try {
        let res = await once(endpoint, query);
        if (res.status === 429) {
          await sleep(1000);
          res = await once(endpoint, query);
        }
        if (res.status === 401) token = null;
        if (!res.ok) throw new IgdbUnavailableError(`IGDB a répondu ${res.status}`);
        return (await res.json()) as T[];
      } catch (err) {
        if (err instanceof IgdbUnavailableError) throw err;
        throw new IgdbUnavailableError(`IGDB injoignable : ${String(err)}`);
      }
    };
    const next = queue.then(run, run);
    queue = next.catch(() => {});
    return next;
  }

  async function byIds(ids: number[]): Promise<IgdbGame[]> {
    const out: IgdbGame[] = [];
    for (const part of chunks([...new Set(ids)], 500)) {
      out.push(...(await post<Raw>('games', `${FIELDS} where id = (${part.join(',')}); limit 500;`)).map(toGame));
    }
    return out;
  }

  return {
    byIds,
    async timeToBeat(ids) {
      const out = new Map<number, number>();
      for (const part of chunks([...new Set(ids)], 500)) {
        const rows = await post<{ game_id: number; hastily?: number; normally?: number; completely?: number }>('game_time_to_beats', `fields game_id, hastily, normally, completely; where game_id = (${part.join(',')}); limit 500;`);
        for (const r of rows) {
          const seconds = r.normally || r.hastily || r.completely;
          if (seconds) out.set(r.game_id, Math.round(seconds / 60));
        }
      }
      return out;
    },
    async sagas(ids) {
      const out = new Map<number, string[]>();
      for (const part of chunks([...new Set(ids)], 400)) {
        const rows = await post<RawSagas & { id: number }>('games', `${SAGA_FIELDS} where id = (${part.join(',')}); limit 500;`);
        for (const r of rows) out.set(r.id, sagaNames(r));
      }
      return out;
    },
    async search(q) {
      return (await post<Raw>('games', `search "${quote(q)}"; ${FIELDS} where version_parent = null; limit 20;`)).map(toGame);
    },
    async searchExact(title) {
      return (await post<Raw>('games', `${FIELDS} where name ~ "${quote(title)}" & version_parent = null; limit 10;`)).map(toGame);
    },
    async bySteamAppIds(appIds) {
      // Un même identifiant peut exister chez plusieurs boutiques : on demande la source et on ne garde que Steam.
      const gameOfApp = new Map<number, number>();
      for (const part of chunks([...new Set(appIds)], 100)) {
        const rows = await post<{ uid: string; game: number; external_game_source?: number; category?: number }>(
          'external_games',
          `fields uid, game, external_game_source, category; where uid = (${part.map((a) => `"${a}"`).join(',')}); limit 500;`,
        );
        for (const r of rows) {
          if ((r.external_game_source ?? r.category) !== STEAM_SOURCE) continue;
          const app = Number(r.uid);
          if (!gameOfApp.has(app)) gameOfApp.set(app, r.game);
        }
      }
      const games = new Map((await byIds([...gameOfApp.values()])).map((g) => [g.igdbId, g]));
      const out = new Map<number, IgdbGame>();
      for (const [app, id] of gameOfApp) {
        const g = games.get(id);
        if (g) out.set(app, g);
      }
      return out;
    },
  };
}
