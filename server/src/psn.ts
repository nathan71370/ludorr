// Jeux joués sur un compte PlayStation.
//
// Sony n'a pas d'accès officiel. Ce parcours est celui de la bibliothèque libre psn-api (github.com/achievements-app/psn-api,
// lue le 2026-12-03), qui se présente comme l'application mobile PlayStation :
//  1. le membre, connecté sur playstation.com, ouvre https://ca.account.sony.com/api/v1/ssocookie et copie le
//     « npsso » (64 caractères) ;
//  2. GET …/api/authz/v3/oauth/authorize avec ce jeton en cookie, sans suivre la redirection : le code est dans
//     l'en-tête Location (un jeton expiré renvoie vers la page de connexion de Sony) ;
//  3. POST …/api/authz/v3/oauth/token (formulaire, authentification Basic de l'application mobile) → jeton d'accès
//     d'une heure et jeton de renouvellement d'environ deux mois, renouvelé à chaque usage ;
//  4. GET m.np.playstation.com/api/gamelist/v2/users/me/titles : jeux PS4 et PS5 lancés au moins une fois, avec
//     durée de jeu (ISO 8601) et date de dernière partie, disque ou dématérialisé ;
//  5. GET m.np.playstation.com/api/trophy/v1/users/me/trophyTitles : sert seulement aux jeux PS3 et PS Vita,
//     que la liste précédente ignore (sans durée de jeu, et seulement ceux qui ont des trophées).
// Rien de tout cela n'est garanti par Sony : si le parcours casse, l'import PlayStation s'arrête, le reste non.
import { AccountAuthError, AccountUnavailableError, dateOf, jsonOf, requester, type AccountSource, type Fetch, type PlayedGame } from './accounts.ts';
import type { PlatformId } from './types.ts';

// Identifiants publics de l'application mobile PlayStation, les mêmes pour tout le monde : pas un secret de Ludorr.
const CLIENT_ID = '09515159-7237-4370-9b40-3806e67c0891';
const BASIC = 'MDk1MTUxNTktNzIzNy00MzcwLTliNDAtMzgwNmU2N2MwODkxOnVjUGprYTV0bnRCMktxc1A=';
const REDIRECT = 'com.scee.psxandroid.scecompcall://redirect';
const SCOPE = 'psn:mobile.v2.core psn:clientapp';
const AUTH = 'https://ca.account.sony.com/api/authz/v3/oauth';
const API = 'https://m.np.playstation.com/api';
const PROFILE = 'https://us-prof.np.community.playstation.net/userProfile/v1/users/me/profile2?fields=onlineId';
export const PSN_NPSSO_URL = 'https://ca.account.sony.com/api/v1/ssocookie';
const WHO = 'PlayStation';

/** Le membre colle le jeton seul, ou toute la réponse JSON affichée par Sony. */
export function parseNpsso(input: string): string | null {
  const raw = input.trim();
  let token = raw.replace(/^"+|"+$/g, '');
  if (raw.startsWith('{')) {
    try {
      const v = (JSON.parse(raw) as { npsso?: unknown }).npsso;
      token = typeof v === 'string' ? v : '';
    } catch {
      return null;
    }
  }
  return /^[A-Za-z0-9]{64}$/.test(token) ? token : null;
}

/** « PT228H56M33S » → minutes entières. */
export function parseDuration(v: unknown): number | null {
  const m = typeof v === 'string' ? /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(v) : null;
  if (!m || m.slice(1).every((x) => x === undefined)) return null;
  return Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

const CATEGORY: Record<string, PlatformId> = { ps5_native_game: 'ps5', ps4_game: 'ps4' };
const OLD: Record<string, PlatformId> = { PS3: 'ps3', PSVITA: 'ps_vita' };

type Tokens = { access_token?: string; refresh_token?: string; id_token?: string };
type Title = { titleId?: string; name?: string; category?: string; playDuration?: string; lastPlayedDateTime?: string };
type Trophy = { npCommunicationId?: string; trophyTitleName?: string; trophyTitlePlatform?: string; lastUpdatedDateTime?: string };

export function createPsn({ fetch: f = fetch }: { fetch?: Fetch } = {}): AccountSource {
  const request = requester(f, WHO);

  async function tokens(params: Record<string, string>): Promise<Required<Pick<Tokens, 'access_token' | 'refresh_token'>> & Tokens> {
    const res = await request(`${AUTH}/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${BASIC}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...params, token_format: 'jwt' }).toString(),
    });
    if (res.status >= 500 || res.status === 429) throw new AccountUnavailableError(`${WHO} a répondu ${res.status}`);
    const j = await jsonOf<Tokens>(res, WHO);
    if (!res.ok || !j.access_token || !j.refresh_token) throw new AccountAuthError(`${WHO} a refusé le jeton (${res.status})`);
    return j as Required<Pick<Tokens, 'access_token' | 'refresh_token'>> & Tokens;
  }

  async function api<T>(url: string, access: string): Promise<T> {
    const res = await request(url, { headers: { Authorization: `Bearer ${access}` } });
    if (res.status === 401) throw new AccountAuthError(`${WHO} a refusé le jeton d'accès`);
    if (!res.ok) throw new AccountUnavailableError(`${WHO} a répondu ${res.status}`);
    return jsonOf<T>(res, WHO);
  }

  return {
    async connect(input) {
      const npsso = parseNpsso(input);
      if (!npsso) throw new AccountAuthError('jeton npsso illisible');
      const q = new URLSearchParams({ access_type: 'offline', client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPE });
      const res = await request(`${AUTH}/authorize?${q}`, { headers: { Cookie: `npsso=${npsso}` }, redirect: 'manual' });
      if (res.status >= 500) throw new AccountUnavailableError(`${WHO} a répondu ${res.status}`);
      const code = /[?&]code=([^&]+)/.exec(res.headers.get('location') ?? '')?.[1];
      if (!code) throw new AccountAuthError('npsso expiré ou refusé');
      const t = await tokens({ code: decodeURIComponent(code), redirect_uri: REDIRECT, grant_type: 'authorization_code' });
      let accountId = '';
      try {
        accountId = String((JSON.parse(Buffer.from((t.id_token ?? '').split('.')[1] ?? '', 'base64url').toString('utf8')) as { sub?: unknown }).sub ?? '');
      } catch { /* pas d'identifiant lisible : le pseudo ou le libellé par défaut suffira */ }
      let label = 'Compte PlayStation';
      try {
        const p = await api<{ profile?: { onlineId?: unknown } }>(PROFILE, t.access_token);
        if (typeof p.profile?.onlineId === 'string' && p.profile.onlineId) label = p.profile.onlineId;
      } catch { /* le pseudo est un confort */ }
      return { accountId: accountId || label, label, secret: t.refresh_token };
    },

    async played(secret, rotated) {
      const t = await tokens({ refresh_token: secret, grant_type: 'refresh_token', scope: SCOPE });
      rotated?.(t.refresh_token);
      const games: PlayedGame[] = [];
      for (let offset = 0, guard = 0; guard < 50; guard++) {
        const page = await api<{ titles?: Title[]; totalItemCount?: number; nextOffset?: number }>(`${API}/gamelist/v2/users/me/titles?limit=200&offset=${offset}&categories=ps4_game,ps5_native_game`, t.access_token);
        const titles = page.titles ?? [];
        for (const x of titles) {
          const platform = CATEGORY[x.category ?? ''];
          if (!platform || !x.titleId || !x.name) continue;
          games.push({ externalId: x.titleId, title: x.name, platform, playtimeMinutes: parseDuration(x.playDuration), lastPlayedAt: dateOf(x.lastPlayedDateTime), played: true });
        }
        offset += titles.length;
        if (!titles.length || offset >= (page.totalItemCount ?? 0)) break;
      }
      // PS3 et Vita : par les trophées. Une panne ici ne doit pas faire perdre la liste principale.
      try {
        const page = await api<{ trophyTitles?: Trophy[] }>(`${API}/trophy/v1/users/me/trophyTitles?limit=800&offset=0`, t.access_token);
        for (const x of page.trophyTitles ?? []) {
          const on = (x.trophyTitlePlatform ?? '').split(',').map((s) => s.trim());
          if (on.includes('PS4') || on.includes('PS5') || !x.npCommunicationId || !x.trophyTitleName) continue;
          const platform = on.map((p) => OLD[p]).find(Boolean);
          if (platform) games.push({ externalId: x.npCommunicationId, title: x.trophyTitleName, platform, playtimeMinutes: null, lastPlayedAt: dateOf(x.lastUpdatedDateTime), played: true });
        }
      } catch (err) {
        if (!(err instanceof AccountUnavailableError) && !(err instanceof AccountAuthError)) throw err;
      }
      return { games, secret: t.refresh_token };
    },
  };
}
