// Jeux joués sur un compte Nintendo (Switch et Switch 2), avec le temps de jeu.
//
// Nintendo n'a pas d'accès officiel. Ce parcours est celui de l'application mobile « Nintendo Switch Parental
// Controls / Nintendo Switch App » tel que le documentent les clients libres (nxapi, lus le 2026-12-03) :
//  1. le membre ouvre la page de connexion Nintendo ; sur « Choisir cette personne », il copie le lien du bouton
//     (npf5c38e31cd085304b://auth#session_token_code=…) au lieu de cliquer ;
//  2. POST accounts.nintendo.com/connect/1.0.0/api/session_token (code + secret du défi) → jeton de session,
//     valable environ deux ans ;
//  3. POST …/api/token avec ce jeton de session → jetons d'accès de quinze minutes ;
//  4. GET app-api.znej.nintendo.com/api/v2.0/users/me/play_histories → tous les logiciels lancés sur les consoles
//     du compte, cartouches comprises, avec minutes jouées et date de dernière partie.
// Rien de tout cela n'est garanti par Nintendo : si le parcours casse, l'import Nintendo s'arrête, le reste non.
import { createHash, randomBytes } from 'node:crypto';
import { AccountAuthError, AccountUnavailableError, dateOf, jsonOf, requester, type AccountSource, type Fetch, type PlayedGame } from './accounts.ts';
import type { PlatformId } from './types.ts';

// Identifiant public de l'application mobile de Nintendo, le même pour tout le monde.
const CLIENT_ID = '5c38e31cd085304b';
const REDIRECT = `npf${CLIENT_ID}://auth`;
const CONNECT = 'https://accounts.nintendo.com/connect/1.0.0';
const ME = 'https://api.accounts.nintendo.com/2.0.0/users/me';
const HISTORY = 'https://app-api.znej.nintendo.com/api/v2.0/users/me/play_histories';
const WHO = 'Nintendo';

/** Le lien copié sur « Choisir cette personne » → le code qu'il porte. */
export function parseSessionCode(input: string): string | null {
  const raw = input.trim();
  if (!raw.startsWith('npf')) return null;
  return /[#&?]session_token_code=([^&\s]+)/.exec(raw)?.[1] ?? null;
}

const MACHINE: Record<string, PlatformId> = { HAC: 'switch', BEE: 'switch2' };
type History = { titleId?: string; titleName?: string; platform?: string; lastPlayedAt?: string; totalPlayedMinutes?: number };
type Tokens = { access_token?: string; id_token?: string };

export function createNintendo({ fetch: f = fetch }: { fetch?: Fetch } = {}): AccountSource {
  const request = requester(f, WHO);

  async function tokens(sessionToken: string): Promise<Tokens> {
    const res = await request(`${CONNECT}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: CLIENT_ID, session_token: sessionToken, grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer-session-token' }),
    });
    if (res.status >= 500 || res.status === 429) throw new AccountUnavailableError(`${WHO} a répondu ${res.status}`);
    const j = await jsonOf<Tokens>(res, WHO);
    if (!res.ok || !j.access_token) throw new AccountAuthError(`${WHO} a refusé la session (${res.status})`);
    return j;
  }
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}`, Accept: 'application/json', 'gentry-locale': 'en-US' });

  return {
    begin() {
      const state = randomBytes(32).toString('base64url');
      const q = new URLSearchParams({
        state: randomBytes(16).toString('base64url'),
        redirect_uri: REDIRECT,
        client_id: CLIENT_ID,
        scope: 'openid user user.mii user.email user.links[].id',
        response_type: 'session_token_code',
        session_token_code_challenge: createHash('sha256').update(state).digest('base64url'),
        session_token_code_challenge_method: 'S256',
        theme: 'login_form',
      });
      return { url: `${CONNECT}/authorize?${q}`, state };
    },

    async connect(input, verifier) {
      const code = parseSessionCode(input);
      if (!code || !verifier) throw new AccountAuthError('lien Nintendo illisible, ou page de connexion ouverte depuis trop longtemps');
      const res = await request(`${CONNECT}/api/session_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ client_id: CLIENT_ID, session_token_code: code, session_token_code_verifier: verifier }).toString(),
      });
      if (res.status >= 500) throw new AccountUnavailableError(`${WHO} a répondu ${res.status}`);
      const j = await jsonOf<{ session_token?: string }>(res, WHO);
      if (!res.ok || !j.session_token) throw new AccountAuthError(`${WHO} a refusé le code (${res.status})`);
      const t = await tokens(j.session_token);
      let accountId = '', label = 'Compte Nintendo';
      try {
        const me = await request(ME, { headers: bearer(t.access_token!) });
        const u = me.ok ? await jsonOf<{ id?: unknown; nickname?: unknown }>(me, WHO) : {};
        if (typeof u.id === 'string') accountId = u.id;
        if (typeof u.nickname === 'string' && u.nickname) label = u.nickname;
      } catch { /* le surnom est un confort */ }
      return { accountId: accountId || label, label, secret: j.session_token };
    },

    async played(secret) {
      const t = await tokens(secret);
      // Selon les comptes, l'historique veut le jeton d'accès ou le jeton d'identité : on essaie les deux.
      let res = await request(HISTORY, { headers: bearer(t.access_token!) });
      if ((res.status === 401 || res.status === 403) && t.id_token) res = await request(HISTORY, { headers: bearer(t.id_token) });
      if (!res.ok) throw new AccountUnavailableError(`${WHO} a répondu ${res.status}`);
      const j = await jsonOf<{ playHistories?: History[]; hiddenTitleList?: unknown[] }>(res, WHO);
      const hidden = new Set((j.hiddenTitleList ?? []).map((h) => (typeof h === 'string' ? h : String((h as { titleId?: unknown })?.titleId ?? ''))));
      const games: PlayedGame[] = [];
      for (const h of j.playHistories ?? []) {
        const platform = MACHINE[h.platform ?? ''];
        if (!platform || !h.titleId || !h.titleName || hidden.has(h.titleId)) continue;
        games.push({ externalId: `${h.platform}:${h.titleId}`, title: h.titleName, platform, playtimeMinutes: typeof h.totalPlayedMinutes === 'number' ? h.totalPlayedMinutes : null, lastPlayedAt: dateOf(h.lastPlayedAt), played: true });
      }
      return { games, secret };
    },
  };
}
