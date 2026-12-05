// Client de la bibliothèque Epic Games.
//
// Epic n'a pas d'API publique pour lire une bibliothèque. Ce parcours est celui du lanceur libre Legendary
// (github.com/derrod/legendary, legendary/api/egs.py et legendary/core.py, lus le 2026-12-03) :
//  1. le membre se connecte sur epicgames.com, qui lui affiche un « authorizationCode » ;
//  2. POST https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token, en formulaire,
//     authentification Basic avec l'identifiant public du lanceur Epic, grant_type=authorization_code (puis
//     refresh_token), token_type=eg1 → access_token, refresh_token, account_id, displayName ;
//     une réponse contenant « errorCode » est un refus ;
//  3. GET https://library-service.live.use1a.on.epicgames.com/library/api/public/items?includeMetadata=true,
//     paginé par responseMetadata.nextCursor → records[] { namespace, catalogItemId, appName, sandboxType } ;
//  4. le titre vient du catalogue : GET https://catalog-public-service-prod06.ol.epicgames.com
//     /catalog/api/shared/namespace/{namespace}/bulk/items?id={catalogItemId}&includeDLCDetails=true
//     &includeMainGameDetails=true&country=US&locale=en → { [catalogItemId]: { title, categories, mainGameItem } }.
// Ce qui n'est pas un jeu, comme chez Legendary : namespace « ue » (Unreal Engine), entrée sans appName ou
// d'appName « 1 », sandboxType « PRIVATE », fiche avec mainGameItem (extension), catégorie « mods ».
// Rien de tout cela n'est garanti par Epic : si le parcours casse, l'import Epic s'arrête, le reste de l'app non.
import type { Epic, EpicSession } from './types.ts';

/** Epic refuse le code ou le jeton : le membre doit se reconnecter. */
export class EpicAuthError extends Error { override name = 'EpicAuthError'; }
export class EpicUnavailableError extends Error { override name = 'EpicUnavailableError'; }

// Identifiant public du lanceur Epic (launcherAppClient2), le même pour tout le monde : ce n'est pas un secret de Ludorr.
const CLIENT_ID = '34a02cf8f4414e29b15921876da36f9a';
const CLIENT_SECRET = 'daafbccc737745039dffe53d94fc76cf';
const USER_AGENT = 'UELauncher/11.0.1-14907503+++Portal+Release-Live Windows/10.0.19041.1.256.64bit';
const OAUTH = 'https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token';
const LIBRARY = 'https://library-service.live.use1a.on.epicgames.com/library/api/public/items';
const CATALOG = 'https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace';
const LOGIN_URL = `https://www.epicgames.com/id/login?redirectUrl=${encodeURIComponent(`https://www.epicgames.com/id/api/redirect?clientId=${CLIENT_ID}&responseType=code`)}`;

const EDITIONS = /\s*[:\-–—]?\s*\b(?:standard|deluxe|digital deluxe|ultimate|definitive|complete|gold|premium|enhanced|legendary|special|game of the year|goty)\s+edition\s*$/i;

/** Retire ce que les boutiques ajoutent au nom : ™, ®, « Standard Edition »… (« Director's Cut » reste). */
export function cleanTitle(s: string): string {
  const bare = s.replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
  return bare.replace(EDITIONS, '').replace(/\s+goty$/i, '').trim() || bare;
}

/** Forme de comparaison d'un titre : minuscules, sans accents, sans ponctuation ni mention d'édition. */
export function normalizeTitle(s: string): string {
  return cleanTitle(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘`]/g, "'").toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Le membre colle le code seul, ou toute la réponse JSON affichée par Epic. */
export function parseEpicCode(input: string): string | null {
  const raw = input.trim();
  if (raw.startsWith('{')) {
    try {
      const code = (JSON.parse(raw) as { authorizationCode?: unknown }).authorizationCode;
      return typeof code === 'string' && code ? code : null;
    } catch {
      return null;
    }
  }
  const code = raw.replace(/^"+|"+$/g, '').trim();
  return code && !/\s/.test(code) ? code : null;
}

type LibraryRecord = { namespace?: string; catalogItemId?: string; appName?: string; sandboxType?: string };
type CatalogItem = { title?: string; categories?: { path?: string }[]; mainGameItem?: unknown };

export function createEpic({ fetch: f = fetch, concurrency = 6 }: { fetch?: typeof fetch; concurrency?: number } = {}): Epic {
  async function request(url: string, init: RequestInit): Promise<Response> {
    try {
      return await f(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...init.headers }, signal: AbortSignal.timeout(15_000) });
    } catch (err) {
      throw new EpicUnavailableError(`Epic injoignable : ${String(err)}`);
    }
  }

  async function token(params: Record<string, string>): Promise<EpicSession> {
    const res = await request(OAUTH, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...params, token_type: 'eg1' }).toString(),
    });
    if (res.status >= 500) throw new EpicUnavailableError(`Epic a répondu ${res.status}`);
    const j = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!j || j.errorCode || !res.ok) throw new EpicAuthError(String(j?.errorCode ?? `réponse ${res.status}`));
    if (typeof j.access_token !== 'string' || typeof j.refresh_token !== 'string') throw new EpicAuthError('réponse sans jeton');
    return { accessToken: j.access_token, refreshToken: j.refresh_token, accountId: String(j.account_id ?? ''), displayName: String(j.displayName ?? 'Compte Epic') };
  }

  async function get(url: string, accessToken: string): Promise<any> {
    const res = await request(url, { headers: { Authorization: `bearer ${accessToken}` } });
    if (res.status === 401 || res.status === 403) throw new EpicAuthError(`Epic a répondu ${res.status}`);
    if (!res.ok) throw new EpicUnavailableError(`Epic a répondu ${res.status}`);
    return res.json();
  }

  return {
    loginUrl: LOGIN_URL,
    exchangeCode: (code) => token({ grant_type: 'authorization_code', code }),
    refresh: (refreshToken) => token({ grant_type: 'refresh_token', refresh_token: refreshToken }),
    async library(accessToken) {
      const records = new Map<string, LibraryRecord>();
      let cursor: string | undefined;
      // Garde-fou : une pagination qui tournerait en rond ne bloque pas la synchro.
      for (let page = 0; page < 200; page++) {
        const j = await get(`${LIBRARY}?${new URLSearchParams({ includeMetadata: 'true', ...(cursor ? { cursor } : {}) })}`, accessToken);
        for (const r of (j?.records ?? []) as LibraryRecord[]) {
          if (!r.catalogItemId || !r.namespace || r.namespace === 'ue' || !r.appName || r.appName === '1' || r.sandboxType === 'PRIVATE') continue;
          records.set(r.catalogItemId, r);
        }
        cursor = j?.responseMetadata?.nextCursor || undefined;
        if (!cursor) break;
      }
      const todo = [...records.values()];
      const games: { id: string; title: string; launchRef?: string }[] = [];
      const worker = async () => {
        for (let r = todo.pop(); r; r = todo.pop()) {
          const id = r.catalogItemId!;
          const j = await get(`${CATALOG}/${encodeURIComponent(r.namespace!)}/bulk/items?${new URLSearchParams({ id, includeDLCDetails: 'true', includeMainGameDetails: 'true', country: 'US', locale: 'en' })}`, accessToken);
          const item = j?.[id] as CatalogItem | undefined;
          if (!item?.title || item.mainGameItem || item.categories?.some((c) => c.path === 'mods')) continue;
          games.push({ id, title: item.title, launchRef: `${r.namespace}:${id}:${r.appName}` });
        }
      };
      await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
      return games;
    },
  };
}
