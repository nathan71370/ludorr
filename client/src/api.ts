import { signInUrl, type AuthInfo } from './auth.ts';
import { getLang, msgs, tr } from './i18n.ts';

const M = msgs(
  { network: 'Connexion impossible. Vérifie ton réseau.', error: (status: number) => `Erreur ${status}` },
  { network: 'Could not connect. Check your network.', error: (status) => `Error ${status}` },
);
import type { Activity, Entry, GameList, IgdbGame, LinkInfo, ListSummary, Me, MemberSummary, Notice, Opinion, Pending, PickFilters, PickResult, PlatformId, Progress, Provider, Recap, Stats, Suggestion, SyncJob, Vocabulary, Vote, Wish } from './types.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      // La langue choisie : le serveur y écrit ses messages.
      headers: { 'accept-language': getLang(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'reseau', tr(M).network);
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && data?.loginUrl) {
    // session expirée : on repasse par la connexion
    location.href = signInUrl(data.loginUrl, location);
  }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'erreur', data?.message ?? tr(M).error(res.status));
  return data as T;
}

const user = (id?: number) => (id ? `?user=${id}` : '');
export type PlatformChoice = { platform: PlatformId; stillOwned?: boolean; physical?: boolean };

export const api = {
  me: () => call<Me>('GET', '/api/me'),
  authState: (invite?: string | null) => call<AuthInfo>('GET', `/api/auth/state${invite ? `?invite=${encodeURIComponent(invite)}` : ''}`),
  signup: (b: { pseudo?: string; password: string; invite?: string | null }) => call<{ ok: true }>('POST', '/api/auth/signup', b),
  login: (pseudo: string, password: string) => call<{ ok: true }>('POST', '/api/auth/login', { pseudo, password }),
  logout: () => call<{ ok: true }>('POST', '/api/auth/logout', {}),
  createInvite: (userId?: number) => call<{ token: string; expiresAt: number }>('POST', '/api/auth/invites', userId ? { userId } : {}),
  changePassword: (current: string, next: string) => call<{ ok: true }>('POST', '/api/auth/password', { current, next }),
  library: (userId?: number) => call<Entry[]>('GET', `/api/library${user(userId)}`),
  addEntry: (gameId: number, platforms: PlatformChoice[], played = false) => call<Entry>('POST', '/api/entries', { gameId, platforms, played }),
  patchEntry: (id: number, patch: { rating?: number | null; review?: string | null; played?: boolean; progress?: Progress | null }) => call<Entry>('PATCH', `/api/entries/${id}`, patch),
  deleteEntry: (id: number) => call<{ ok: true }>('DELETE', `/api/entries/${id}`),
  setOwnership: (id: number, platform: PlatformId, o: { stillOwned?: boolean; physical?: boolean; playtimeMinutes?: number | null }) => call<Entry>('PUT', `/api/entries/${id}/ownerships/${platform}`, o),
  removeOwnership: (id: number, platform: PlatformId) => call<Entry>('DELETE', `/api/entries/${id}/ownerships/${platform}`),
  opinions: (gameId: number) => call<Opinion[]>('GET', `/api/games/${gameId}/opinions`),
  search: (q: string) => call<IgdbGame[]>('GET', `/api/search?q=${encodeURIComponent(q)}`),
  saveGame: (igdbId: number) => call<{ gameId: number }>('POST', '/api/games', { igdbId }),
  saveCustomGame: (g: { name: string; genres?: string[]; modes?: string[] }) => call<{ gameId: number }>('POST', '/api/games/custom', g),
  stats: (userId?: number) => call<Stats>('GET', `/api/stats${user(userId)}`),
  members: () => call<MemberSummary[]>('GET', '/api/members'),
  links: () => call<LinkInfo[]>('GET', '/api/links'),
  linkSteam: (input: string) => call<{ steamId: string }>('POST', '/api/links/steam', { input }),
  linkEpic: (code: string) => call<{ displayName: string }>('POST', '/api/links/epic', { code }),
  beginLink: (p: Provider) => call<{ url: string }>('GET', `/api/links/${p}/begin`),
  linkAccount: (p: Provider, input: string) => call<{ label: string }>('POST', `/api/links/${p}`, { input }),
  unlink: (p: Provider) => call<{ ok: true }>('DELETE', `/api/links/${p}`),
  startSync: (p: Provider) => call<SyncJob>('POST', `/api/sync/${p}`),
  sync: (p: Provider) => call<SyncJob | null>('GET', `/api/sync/${p}`),
  pending: () => call<Pending[]>('GET', '/api/pending'),
  resolvePending: (id: number, igdbId: number) => call<Entry>('POST', `/api/pending/${id}/resolve`, { igdbId }),
  keepPending: (id: number) => call<Entry>('POST', `/api/pending/${id}/resolve`, { asIs: true }),
  ignorePending: (id: number) => call<{ ok: true }>('POST', `/api/pending/${id}/ignore`),
  wishes: () => call<Wish[]>('GET', '/api/wishes'),
  wish: (gameId: number) => call<{ ok: true }>('POST', '/api/wishes', { gameId }),
  unwish: (gameId: number) => call<{ ok: true }>('DELETE', `/api/wishes/${gameId}`),
  activity: () => call<Activity[]>('GET', '/api/activity'),
  suggestions: () => call<Suggestion[]>('GET', '/api/suggestions'),
  lists: (userId?: number) => call<ListSummary[]>('GET', `/api/lists${user(userId)}`),
  list: (id: number) => call<GameList>('GET', `/api/lists/${id}`),
  createList: (name: string, ranked: boolean) => call<GameList>('POST', '/api/lists', { name, ranked }),
  patchList: (id: number, patch: { name?: string; ranked?: boolean; order?: number[] }) => call<GameList>('PATCH', `/api/lists/${id}`, patch),
  deleteList: (id: number) => call<{ ok: true }>('DELETE', `/api/lists/${id}`),
  addToList: (id: number, gameId: number) => call<GameList>('PUT', `/api/lists/${id}/games/${gameId}`, {}),
  removeFromList: (id: number, gameId: number) => call<GameList>('DELETE', `/api/lists/${id}/games/${gameId}`),
  votes: () => call<Vote[]>('GET', '/api/votes'),
  vote: (id: number) => call<Vote>('GET', `/api/votes/${id}`),
  startVote: (members: number[]) => call<Vote>('POST', '/api/votes', { members }),
  voteBallot: (id: number, games: number[]) => call<Vote>('PUT', `/api/votes/${id}/ballot`, { games }),
  voteOption: (id: number, gameId: number, on: boolean) => call<Vote>(on ? 'PUT' : 'DELETE', `/api/votes/${id}/options/${gameId}`),
  voteClose: (id: number) => call<Vote>('POST', `/api/votes/${id}/close`),
  voteCancel: (id: number) => call<{ ok: true }>('DELETE', `/api/votes/${id}`),
  mcpToken: () => call<McpTokenState>('GET', '/api/mcp/token'),
  createMcpToken: () => call<McpTokenState & { token: string }>('POST', '/api/mcp/token'),
  deleteMcpToken: () => call<McpTokenState>('DELETE', '/api/mcp/token'),
  llmKey: () => call<LlmKeyState>('GET', '/api/llm-key'),
  saveLlmKey: (k: { provider: LlmKeyProvider; key?: string; model?: string; baseUrl?: string }) => call<LlmKeyState>('PUT', '/api/llm-key', k),
  deleteLlmKey: () => call<LlmKeyState>('DELETE', '/api/llm-key'),
  pushKey: () => call<{ publicKey: string }>('GET', '/api/push/key'),
  pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) => call<{ ok: true }>('POST', '/api/push/subscribe', sub),
  pushUnsubscribe: (endpoint: string) => call<{ ok: true }>('POST', '/api/push/unsubscribe', { endpoint }),
  notices: () => call<Notice[]>('GET', '/api/notifications'),
  readNotices: () => call<{ ok: true }>('POST', '/api/notifications/read'),
  recap: (year?: number) => call<Recap>('GET', `/api/recap${year ? `?year=${year}` : ''}`),
  vocabulary: () => call<Vocabulary>('GET', '/api/pick/vocabulary'),
  pick: (req: { sentence?: string; filters?: PickFilters; exclude?: number[] }) => call<PickResult>('POST', '/api/pick', req),
};
export type Api = typeof api;

export type LlmKeyProvider = 'groq' | 'anthropic' | 'custom';
export type LlmKeyState = { available: boolean; exists: boolean; provider: LlmKeyProvider | null; model: string | null; baseUrl: string | null; hint: string | null };
export type McpTokenState = { exists: boolean; createdAt: number | null; lastUsedAt: number | null };
