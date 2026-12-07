// Serveur MCP : un assistant (Claude ou autre) lit et tient à jour la bibliothèque d'un membre.
// Chaque membre crée son jeton dans les réglages ; le jeton n'ouvre que /mcp, et seulement ses données à lui.
// Les outils repassent par l'API de l'appli : mêmes règles, mêmes contrôles, rien à tenir en double.
import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import type { Ctx } from './app.ts';
import { viewerOf, type Viewer } from './auth.ts';
import { PLATFORMS } from './platforms.ts';
import { PROGRESS, type Entry, type IgdbGame } from './types.ts';

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

/** Création, état et suppression du jeton du membre connecté. Le jeton en clair n'est rendu qu'à sa création. */
export function registerMcpTokens(app: Hono, { db, now }: Ctx): void {
  const state = (userId: number) => {
    const row = db.prepare('SELECT created_at, last_used_at FROM mcp_tokens WHERE user_id = ?').get(userId) as { created_at: number; last_used_at: number | null } | undefined;
    return { exists: !!row, createdAt: row?.created_at ?? null, lastUsedAt: row?.last_used_at ?? null };
  };
  app.get('/api/mcp/token', (c) => c.json(state(viewerOf(c).userId)));
  app.post('/api/mcp/token', (c) => {
    const v = viewerOf(c);
    const token = `ludorr_${randomBytes(32).toString('base64url')}`;
    db.prepare('INSERT INTO mcp_tokens (user_id, pseudo, hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET pseudo = excluded.pseudo, hash = excluded.hash, created_at = excluded.created_at, last_used_at = NULL')
      .run(v.userId, v.pseudo, hashOf(token), now());
    return c.json({ ...state(v.userId), token });
  });
  app.delete('/api/mcp/token', (c) => {
    db.prepare('DELETE FROM mcp_tokens WHERE user_id = ?').run(viewerOf(c).userId);
    return c.json(state(viewerOf(c).userId));
  });
}

type Result = { content: { type: 'text'; text: string }[]; isError?: boolean };
type Call = (method: string, path: string, body?: unknown) => Promise<{ ok: boolean; data: unknown }>;

const text = (value: unknown, isError = false): Result => ({ content: [{ type: 'text', text: JSON.stringify(value) }], ...(isError ? { isError } : {}) });
/** Réponse de l'API → réponse d'outil ; un refus de l'API devient une erreur d'outil avec son message. */
const reply = ({ ok, data }: { ok: boolean; data: unknown }, shape: (data: any) => unknown = (d) => d): Result =>
  ok ? text(shape(data)) : text((data as { message?: string; error?: string })?.message ?? (data as { error?: string })?.error ?? 'error', true);

const playtime = (e: Entry) => e.ownerships.reduce((sum, o) => sum + (o.playtimeMinutes ?? 0), 0);
const brief = (e: Entry) => ({
  id: e.id, name: e.game.name, year: e.game.releaseDate ? new Date(e.game.releaseDate).getUTCFullYear() : null, genres: e.game.genres,
  platforms: e.ownerships.map((o) => o.platform), rating: e.rating, progress: e.progress, played: e.played, playtimeMinutes: playtime(e),
});

const id = z.number().int().describe('Entry id, from get_library');
const platform = z.enum(PLATFORMS.map((p) => p.id) as [string, ...string[]]);
const progress = z.enum(PROGRESS as unknown as [string, ...string[]]).describe('playing, finished, retired (played a lot, cannot be finished, not playing any more), dropped, or backlog (to play)');

function createServer(api: Call): McpServer {
  const server = new McpServer({ name: 'ludorr', version: '1.0.0' });

  server.registerTool('get_library', {
    title: 'Read the library',
    description: 'Lists the games in the member\'s library (name, year, genres, platforms, score out of 10, progress, playtime in minutes), sorted by name. Filter and page with the arguments; `total` is the number of matches before paging.',
    inputSchema: {
      text: z.string().optional().describe('Part of the game\'s name'),
      platform: platform.optional(),
      progress: progress.optional(),
      played: z.boolean().optional().describe('true: played; false: never played'),
      rated: z.boolean().optional().describe('true: has a score; false: no score yet'),
      limit: z.number().int().min(1).max(200).optional().describe('Default 50'),
      offset: z.number().int().min(0).optional(),
    },
    annotations: { readOnlyHint: true },
  }, async (a) => reply(await api('GET', '/api/library'), (all: Entry[]) => {
    const needle = a.text?.trim().toLowerCase();
    const hits = all
      .filter((e) => (!needle || e.game.name.toLowerCase().includes(needle))
        && (!a.platform || e.ownerships.some((o) => o.platform === a.platform))
        && (!a.progress || e.progress === a.progress)
        && (a.played === undefined || e.played === a.played)
        && (a.rated === undefined || (e.rating !== null) === a.rated))
      .sort((x, y) => x.game.name.localeCompare(y.game.name));
    const from = a.offset ?? 0;
    return { total: hits.length, games: hits.slice(from, from + (a.limit ?? 50)).map(brief) };
  }));

  server.registerTool('get_game', {
    title: 'Read one game',
    description: 'Everything about one game of the library: summary, review, each platform with its playtime, dates.',
    inputSchema: { id },
    annotations: { readOnlyHint: true },
  }, async (a) => {
    const res = await api('GET', '/api/library');
    if (!res.ok) return reply(res);
    const entry = (res.data as Entry[]).find((e) => e.id === a.id);
    return entry ? text(entry) : text('No game with this id in the library.', true);
  });

  server.registerTool('update_game', {
    title: 'Score, review or progress',
    description: 'Changes the score, the review, the progress or the "played" box of one game. Only the fields given change; null clears a score, a review or a progress.',
    inputSchema: {
      id,
      rating: z.number().min(0).max(10).nullable().optional().describe('Score out of 10, in half points'),
      review: z.string().nullable().optional(),
      progress: progress.nullable().optional(),
      played: z.boolean().optional(),
    },
  }, async ({ id, ...patch }) => reply(await api('PATCH', `/api/entries/${id}`, patch)));

  server.registerTool('set_platform', {
    title: 'Add or change a platform',
    description: 'Adds a platform to a game of the library, or changes it: playtime in minutes (null clears it; a sync that reports a time replaces it), physical copy, still owned or not.',
    inputSchema: {
      id, platform,
      playtimeMinutes: z.number().int().nullable().optional(),
      physical: z.boolean().optional(),
      stillOwned: z.boolean().optional(),
    },
  }, async ({ id, platform, ...o }) => reply(await api('PUT', `/api/entries/${id}/ownerships/${platform}`, o)));

  server.registerTool('search_catalog', {
    title: 'Search the game database',
    description: 'Searches the game database (IGDB) by name, to find the igdbId of a game to add with add_game.',
    inputSchema: { query: z.string().min(2) },
    annotations: { readOnlyHint: true },
  }, async (a) => reply(await api('GET', `/api/search?q=${encodeURIComponent(a.query)}`), (games: IgdbGame[]) =>
    games.map((g) => ({ igdbId: g.igdbId, name: g.name, year: g.releaseDate ? new Date(g.releaseDate).getUTCFullYear() : null, platforms: g.platformHints }))));

  server.registerTool('add_game', {
    title: 'Add a game',
    description: 'Adds a game to the library on one or several platforms. Get the igdbId from search_catalog first. Adding a game already there only adds the platforms.',
    inputSchema: { igdbId: z.number().int(), platforms: z.array(platform).min(1), played: z.boolean().optional() },
  }, async (a) => {
    const known = await api('POST', '/api/games', { igdbId: a.igdbId });
    if (!known.ok) return reply(known);
    return reply(await api('POST', '/api/entries', { gameId: (known.data as { gameId: number }).gameId, platforms: a.platforms.map((p) => ({ platform: p })), played: a.played }));
  });

  server.registerTool('remove_game', {
    title: 'Remove a game',
    description: 'Removes a game from the library, with its score and review. An imported game will not come back at the next sync.',
    inputSchema: { id },
    annotations: { destructiveHint: true },
  }, async (a) => reply(await api('DELETE', `/api/entries/${a.id}`)));

  server.registerTool('get_stats', {
    title: 'Read the stats',
    description: 'Totals, genres played and best rated, scores, platforms, progress, release years and top games of the library.',
    annotations: { readOnlyHint: true },
  }, async () => reply(await api('GET', '/api/stats')));

  server.registerTool('pick_game', {
    title: 'What are we playing?',
    description: 'Draws one game from the library that fits a sentence ("something short for two on the couch"), and says how many games matched.',
    inputSchema: { sentence: z.string() },
  }, async (a) => reply(await api('POST', '/api/pick', { sentence: a.sentence })));

  return server;
}

/** Monte `/mcp`, avant la garde de session : le jeton « Bearer » dit qui appelle. */
export function mountMcp(app: Hono, db: DatabaseSync, now: () => number): void {
  app.all('/mcp', async (c) => {
    const given = c.req.header('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const row = given ? (db.prepare('SELECT user_id, pseudo FROM mcp_tokens WHERE hash = ?').get(hashOf(given)) as { user_id: number; pseudo: string } | undefined) : undefined;
    if (!row) return c.json({ error: 'missing or invalid MCP token' }, 401, { 'www-authenticate': 'Bearer realm="ludorr"' });
    db.prepare('UPDATE mcp_tokens SET last_used_at = ? WHERE user_id = ?').run(now(), row.user_id);
    const mcpViewer: Viewer = { userId: row.user_id, pseudo: row.pseudo, isAdmin: false };
    const lang = c.req.header('accept-language') ?? 'en';
    const api: Call = async (method, path, body) => {
      const res = await app.request(path, {
        method,
        headers: { 'accept-language': lang, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }, { mcpViewer });
      return { ok: res.ok, data: await res.json().catch(() => null) };
    };
    // Sans session : un serveur et un transport neufs par requête, la réponse part en JSON d'un bloc.
    const server = createServer(api);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await server.connect(transport);
      return await transport.handleRequest(c.req.raw);
    } finally {
      void server.close().catch(() => {});
    }
  });
}
