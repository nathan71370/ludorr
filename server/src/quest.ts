// Jeux d'un compte Meta Quest : la liste des achats, sans temps de jeu (Meta ne le donne nulle part).
//
// Meta n'a aucun accès officiel à la bibliothèque d'un joueur. Ce parcours est celui des outils libres (greffon
// Playnite OculusLibrary de Jeshibu, OculusGraphQLApiLib, lus le 2026-12-03) :
//  1. le membre, connecté sur https://secure.oculus.com, copie le cookie « oc_ac_at » (il commence par OC) ;
//  2. POST https://graph.oculus.com/graphql, en formulaire : access_token, doc_id (une requête enregistrée chez
//     Meta, désignée par son numéro), variables → les applications du compte.
// C'est le plus fragile des imports : Meta remplace ces numéros sans prévenir (la dernière fois fin 2025). On en
// essaie deux, sous les deux formes de réponse connues ; QUEST_DOC_IDS permet d'en donner d'autres sans toucher au code.
// Le jeton donne accès à tout le compte Meta : il est gardé chiffré, comme les autres.
import { AccountAuthError, AccountUnavailableError, requester, type AccountSource, type Fetch, type PlayedGame } from './accounts.ts';

const GRAPH = 'https://graph.oculus.com/graphql?locale=en_US';
export const QUEST_DOC_IDS = ['29383114651302983', '4850747515044496'];
export const QUEST_TOKEN_PAGE = 'https://secure.oculus.com/my/profile/';
const WHO = 'Meta';

/** Le membre colle le jeton seul, la ligne du cookie, ou une requête copiée « en cURL ». */
export function parseMetaToken(input: string): string | null {
  const raw = input.trim();
  const fromCookie = /oc_ac_at=([A-Za-z0-9_|.-]+)/.exec(raw)?.[1];
  const token = fromCookie ?? raw.replace(/^"+|"+$/g, '');
  return /^(OC|FRL)[A-Za-z0-9_|.-]{20,}$/.test(token) ? token : null;
}

type Item = { id?: string; display_name?: string; displayName?: string; platform?: string };
type Wrapped = { item?: Item; node?: { item?: Item } };
type Listing = { nodes?: Wrapped[]; edges?: Wrapped[] };

export function createQuest({ fetch: f = fetch, docIds = QUEST_DOC_IDS }: { fetch?: Fetch; docIds?: string[] } = {}): AccountSource {
  const request = requester(f, WHO);

  /** Les applications rendues par une requête enregistrée, ou `null` si elle ne répond plus comme prévu. */
  async function library(token: string, docId: string): Promise<Item[] | null> {
    const res = await request(GRAPH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ access_token: token, doc_id: docId, variables: '{}' }).toString(),
    });
    const j = (await res.json().catch(() => null)) as { error?: { code?: number; type?: string }; data?: { viewer?: { user?: Record<string, Listing | undefined> | null } } } | null;
    if (j?.error && (j.error.code === 190 || j.error.type === 'OAuthException')) throw new AccountAuthError('Meta a refusé le jeton');
    const user = j?.data?.viewer?.user;
    if (!user) return null;
    const list = user.active_android_entitlements ?? user.active_entitlements;
    const rows = list?.edges ?? list?.nodes;
    if (!Array.isArray(rows)) return null;
    return rows.flatMap((r) => r.node?.item ?? r.item ?? []);
  }

  async function played(secret: string): Promise<{ games: PlayedGame[]; secret: string }> {
    for (const docId of docIds) {
      const items = await library(secret, docId);
      if (!items) continue;
      const seen = new Set<string>();
      const games: PlayedGame[] = [];
      for (const it of items) {
        const title = it.display_name ?? it.displayName;
        // ANDROID_6DOF : les casques Quest. Le reste (Rift sur PC, anciens Go et Gear VR) n'est pas du Quest.
        if (!it.id || !title || (it.platform !== undefined && it.platform !== 'ANDROID_6DOF') || seen.has(it.id)) continue;
        seen.add(it.id);
        games.push({ externalId: it.id, title, platform: 'quest', playtimeMinutes: null, lastPlayedAt: null, played: false });
      }
      return { games, secret };
    }
    throw new AccountUnavailableError('Meta ne répond plus comme prévu : sa requête de bibliothèque a sans doute changé');
  }

  return {
    played,
    async connect(input) {
      const token = parseMetaToken(input);
      if (!token) throw new AccountAuthError('jeton Meta illisible');
      // Lu tout de suite : un jeton refusé se voit à la liaison, pas à la première synchro.
      await played(token);
      return { accountId: 'meta', label: 'Compte Meta', secret: token };
    },
  };
}
