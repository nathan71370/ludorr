// Jeux joués sur un compte Xbox (consoles et Xbox sur PC), par OpenXBL.
//
// Microsoft réserve l'accès officiel à Xbox Live aux applications inscrites dans un annuaire Entra, qu'un compte
// personnel n'a pas. OpenXBL (xbl.io) est un service tiers qui fait cette connexion à notre place : le membre s'y
// connecte avec son compte Xbox, y crée une clé personnelle (page xbl.io/dashboard) et la colle dans Ludorr.
// Documentation lue le 2026-12-03 : https://api.xbl.io/docs
//  - toutes les requêtes portent l'en-tête X-Authorization: <clé> ; les réponses sont enveloppées { content, code } ;
//  - GET /v2/account → content.profileUsers[0] { id (xuid), settings[{ id: "Gamertag", value }] } ;
//  - GET /v2/titles → content { xuid, titles[] { titleId, name, type, devices[], titleHistory.lastTimePlayed } } :
//    tout ce qui a été lancé ; « devices » dit sur quelles machines le jeu existe, pas sur laquelle on y a joué ;
//  - POST /v2/player/stats { xuids, stats: [{ name: "MinutesPlayed", titleId }] } → minutes jouées, que beaucoup de
//    jeux ne renseignent pas (forme de la réponse non documentée : celle de Xbox Live, lue avec prudence) ;
//  - 401 : clé refusée ; 429 : quota dépassé (150 requêtes par heure et par clé dans l'offre gratuite).
// Les données Xbox du membre passent donc par OpenXBL, et la clé est gardée chiffrée comme les autres jetons.
import { AccountAuthError, AccountUnavailableError, dateOf, jsonOf, requester, type AccountSource, type Fetch, type PlayedGame } from './accounts.ts';
import type { PlatformId } from './types.ts';

const API = 'https://api.xbl.io/v2';
export const XBL_KEY_PAGE = 'https://xbl.io/dashboard';
const WHO = 'OpenXBL';
// Une requête de minutes par paquet de jeux : le quota horaire est compté en requêtes.
const STATS_CHUNK = 100;

/** La machine retenue pour un jeu : sa console la plus récente ; le PC seulement s'il n'existe que là. */
export function xboxPlatform(devices: unknown): PlatformId | null {
  const d = Array.isArray(devices) ? devices : [];
  if (d.includes('XboxSeries')) return 'xbox_series';
  if (d.includes('XboxOne')) return 'xbox_one';
  if (d.includes('Xbox360')) return 'xbox_360';
  return d.includes('PC') || d.includes('Win32') ? 'xbox_pc' : null;
}

/** La clé collée par le membre : d'un seul tenant, sans espace. */
export function parseXblKey(input: string): string | null {
  const key = input.trim().replace(/^"+|"+$/g, '').trim();
  return /^[A-Za-z0-9_-]{20,200}$/.test(key) ? key : null;
}

type Title = { titleId?: string | number; name?: string; type?: string; devices?: string[]; titleHistory?: { lastTimePlayed?: string } };
type Profile = { profileUsers?: { id?: string; settings?: { id?: string; value?: string }[] }[] };
type Stats = { statlistscollection?: { stats?: { name?: string; titleid?: string | number; value?: string | number }[] }[] };

export function createXbox({ fetch: f = fetch }: { fetch?: Fetch } = {}): AccountSource {
  const request = requester(f, WHO);

  /** Appelle OpenXBL et rend le contenu, sorti de son enveloppe. */
  async function call<T extends object>(key: string, path: string, body?: unknown): Promise<T> {
    const res = await request(`${API}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'X-Authorization': key, Accept: 'application/json', 'Accept-Language': 'en-US', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401 || res.status === 403) throw new AccountAuthError(`${WHO} a refusé la clé (${res.status})`);
    if (res.status === 429) throw new AccountUnavailableError(`${WHO} : quota de requêtes dépassé pour cette heure`);
    if (!res.ok) throw new AccountUnavailableError(`${WHO} a répondu ${res.status}`);
    const j = await jsonOf<{ content?: T } & T>(res, WHO);
    return j.content && typeof j.content === 'object' ? j.content : j;
  }

  /** Minutes jouées par jeu. Tout échec rend ce qu'on a déjà : les minutes sont un plus. */
  async function minutes(key: string, xuid: string, ids: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    try {
      for (let i = 0; i < ids.length; i += STATS_CHUNK) {
        const j = await call<Stats>(key, '/player/stats', { xuids: [xuid], stats: ids.slice(i, i + STATS_CHUNK).map((titleId) => ({ name: 'MinutesPlayed', titleId })) });
        for (const list of j.statlistscollection ?? []) for (const s of list.stats ?? []) {
          const v = Number(s.value);
          if (s.name === 'MinutesPlayed' && s.titleid !== undefined && s.value !== undefined && s.value !== '' && Number.isFinite(v)) out.set(String(s.titleid), Math.round(v));
        }
      }
    } catch (err) {
      if (!(err instanceof AccountUnavailableError) && !(err instanceof AccountAuthError)) throw err;
    }
    return out;
  }

  return {
    async connect(input) {
      const key = parseXblKey(input);
      if (!key) throw new AccountAuthError('clé OpenXBL illisible');
      const me = (await call<Profile>(key, '/account')).profileUsers?.[0];
      if (!me?.id) throw new AccountUnavailableError(`${WHO} n’a pas donné l’identifiant du joueur`);
      return { accountId: me.id, label: me.settings?.find((s) => s.id === 'Gamertag')?.value || 'Compte Xbox', secret: key };
    },

    async played(secret) {
      const j = await call<{ xuid?: string | number; titles?: Title[] }>(secret, '/titles');
      if (!Array.isArray(j.titles)) throw new AccountUnavailableError(`${WHO} n’a pas rendu la liste des jeux`);
      const kept = j.titles.flatMap((x) => {
        const platform = x.type === 'Game' ? xboxPlatform(x.devices) : null;
        return platform && x.titleId !== undefined && x.name ? [{ id: String(x.titleId), name: x.name, platform, last: dateOf(x.titleHistory?.lastTimePlayed) }] : [];
      });
      const mins = j.xuid !== undefined && kept.length ? await minutes(secret, String(j.xuid), kept.map((k) => k.id)) : new Map<string, number>();
      const games: PlayedGame[] = kept.map((k) => ({ externalId: k.id, title: k.name, platform: k.platform, playtimeMinutes: mins.get(k.id) ?? null, lastPlayedAt: k.last, played: true }));
      return { games, secret };
    },
  };
}
