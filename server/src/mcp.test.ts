import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, type Rig } from './apptest.ts';
import { upsertGame } from './games.ts';

const game = (r: Rig, name: string): number => upsertGame(r.db, { igdbId: null, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, r.now());

let nextId = 1;
async function rpc(r: Rig, token: string | null, method: string, params: unknown = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (token !== null) headers.authorization = `Bearer ${token}`;
  const res = await r.app.request('/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }) });
  return { status: res.status, body: res.status === 200 ? await res.json() : null };
}
async function tool(r: Rig, token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await rpc(r, token, 'tools/call', { name, arguments: args });
  assert.equal(res.status, 200);
  const out = res.body.result as { content: { text: string }[]; isError?: boolean };
  return { isError: out.isError === true, value: JSON.parse(out.content[0].text) };
}
async function tokenFor(r: Rig): Promise<string> {
  const res = await r.post('/api/mcp/token');
  assert.equal(res.status, 200);
  return res.body.token;
}
async function own(r: Rig, name: string): Promise<number> {
  return (await r.post('/api/entries', { gameId: game(r, name), platforms: [{ platform: 'steam' }] })).body.id;
}

test('sans jeton, ou avec un jeton inconnu, le serveur MCP refuse', async () => {
  const r = rig();
  assert.equal((await rpc(r, null, 'tools/list')).status, 401);
  assert.equal((await rpc(r, 'ludorr_nimportequoi', 'tools/list')).status, 401);
});

test('un membre crée son jeton : il n\'est montré qu\'une fois, et ouvre le serveur MCP', async () => {
  const r = rig();
  assert.deepEqual((await r.get('/api/mcp/token')).body, { exists: false, createdAt: null, lastUsedAt: null });
  const token = await tokenFor(r);
  assert.match(token, /^ludorr_[A-Za-z0-9_-]{40,}$/);
  const state = (await r.get('/api/mcp/token')).body;
  assert.equal(state.exists, true);
  assert.equal(state.token, undefined);
  assert.equal(JSON.stringify(r.db.prepare('SELECT * FROM mcp_tokens').all()).includes(token), false);
  const list = await rpc(r, token, 'tools/list');
  assert.equal(list.status, 200);
  const names = list.body.result.tools.map((t: { name: string }) => t.name).sort();
  assert.deepEqual(names, ['add_game', 'get_game', 'get_library', 'get_stats', 'pick_game', 'remove_game', 'search_catalog', 'set_platform', 'update_game']);
  assert.equal((await r.get('/api/mcp/token')).body.lastUsedAt, r.now());
});

test('le jeton agit pour son membre et pour lui seul', async () => {
  const r = rig();
  const hades = await own(r, 'Hades');
  const token = await tokenFor(r);
  r.as(2, 'Bob');
  const celeste = await own(r, 'Celeste');
  const lib = await tool(r, token, 'get_library');
  assert.deepEqual(lib.value.games.map((g: { name: string }) => g.name), ['Hades']);
  r.db.prepare("UPDATE games SET release_date = ? WHERE name = 'Hades'").run(Date.parse('2020-09-17T00:00:00Z'));
  assert.equal((await tool(r, token, 'get_library')).value.games[0].year, 2020);
  const rated = await tool(r, token, 'update_game', { id: hades, rating: 8.5, progress: 'finished' });
  assert.equal(rated.value.rating, 8.5);
  assert.equal(rated.value.progress, 'finished');
  const other = await tool(r, token, 'update_game', { id: celeste, rating: 2 });
  assert.equal(other.isError, true);
  assert.equal((await r.get('/api/library')).body.find((e: { id: number }) => e.id === celeste).rating, null);
});

test('la bibliothèque se filtre, et le temps de jeu se règle par plateforme', async () => {
  const r = rig();
  const hades = await own(r, 'Hades');
  await own(r, 'Celeste');
  const token = await tokenFor(r);
  await tool(r, token, 'set_platform', { id: hades, platform: 'switch', playtimeMinutes: 120 });
  const found = await tool(r, token, 'get_library', { text: 'had' });
  assert.equal(found.value.total, 1);
  assert.deepEqual(found.value.games[0].platforms, ['steam', 'switch']);
  assert.equal(found.value.games[0].playtimeMinutes, 120);
  const bad = await tool(r, token, 'set_platform', { id: hades, platform: 'switch', playtimeMinutes: -1 });
  assert.equal(bad.isError, true);
  const sheet = await tool(r, token, 'get_game', { id: hades });
  assert.equal(sheet.value.game.name, 'Hades');
  await tool(r, token, 'remove_game', { id: hades });
  assert.equal((await tool(r, token, 'get_library')).value.total, 1);
});

test('refaire un jeton périme l\'ancien, le supprimer ferme l\'accès', async () => {
  const r = rig();
  const first = await tokenFor(r);
  const second = await tokenFor(r);
  assert.notEqual(first, second);
  assert.equal((await rpc(r, first, 'tools/list')).status, 401);
  assert.equal((await rpc(r, second, 'tools/list')).status, 200);
  assert.equal((await r.del('/api/mcp/token')).status, 200);
  assert.equal((await rpc(r, second, 'tools/list')).status, 401);
});

test('un jeton ne sert qu\'au serveur MCP : il n\'ouvre pas le reste de l\'appli', async () => {
  const r = rig();
  const token = await tokenFor(r);
  r.setAuth({ status: 'signedOut' });
  const res = await r.app.request('/api/library', { headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.status, 401);
  assert.equal((await rpc(r, token, 'tools/list')).status, 200);
  assert.equal((await tool(r, token, 'get_library')).value.total, 0);
});
