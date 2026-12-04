// Client de l'API web de Steam (clé serveur unique, profils dont les « détails des jeux » sont publics).
import type { Steam } from './types.ts';

export class SteamProfilePrivateError extends Error {}
export class SteamNotFoundError extends Error {}
export class SteamUnavailableError extends Error {}

const API = 'https://api.steampowered.com';

export function createSteam({ apiKey, fetch: f = fetch }: { apiKey: string; fetch?: typeof fetch }): Steam {
  async function get(path: string, params: Record<string, string>): Promise<any> {
    const url = `${API}${path}?${new URLSearchParams({ key: apiKey, format: 'json', ...params })}`;
    let res: Response;
    try {
      res = await f(url);
    } catch (err) {
      throw new SteamUnavailableError(`Steam injoignable : ${String(err)}`);
    }
    if (!res.ok) throw new SteamUnavailableError(`Steam a répondu ${res.status}`);
    return res.json();
  }
  return {
    async resolve(input) {
      const raw = input.trim();
      const direct = /^(\d{17})$/.exec(raw) ?? /steamcommunity\.com\/profiles\/(\d{17})/.exec(raw);
      if (direct) return direct[1];
      const vanity = (/steamcommunity\.com\/id\/([^/?#]+)/.exec(raw)?.[1] ?? raw).trim();
      if (!vanity || /[\s/]/.test(vanity)) throw new SteamNotFoundError();
      const data = await get('/ISteamUser/ResolveVanityURL/v1/', { vanityurl: vanity });
      if (data?.response?.success !== 1 || !data.response.steamid) throw new SteamNotFoundError();
      return String(data.response.steamid);
    },
    async ownedGames(steamId) {
      const data = await get('/IPlayerService/GetOwnedGames/v1/', { steamid: steamId, include_appinfo: '1', include_played_free_games: '1' });
      const games = data?.response?.games;
      // Profil privé : Steam répond un objet vide, sans erreur.
      if (!Array.isArray(games)) throw new SteamProfilePrivateError();
      return games.map((g: any) => ({
        appId: Number(g.appid),
        name: String(g.name ?? `App ${g.appid}`),
        playtimeMinutes: Number(g.playtime_forever ?? 0),
        lastPlayedAt: g.rtime_last_played ? Number(g.rtime_last_played) * 1000 : null,
      }));
    },
  };
}
