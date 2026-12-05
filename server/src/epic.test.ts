import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, type Rig } from './apptest.ts';
import { createEpic, EpicAuthError, EpicUnavailableError, normalizeTitle, parseEpicCode } from './epic.ts';
import { fakeIgdb } from './igdb.test.ts';
import type { Epic, EpicSession, IgdbGame } from './types.ts';

const g = (igdbId: number, name: string): IgdbGame => ({ igdbId, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null, platformHints: [] });

test('normalizeTitle ramène un titre de boutique à son nom nu', () => {
  assert.equal(normalizeTitle('Control™ Ultimate Edition'), 'control');
  assert.equal(normalizeTitle('The Witcher® 3: Wild Hunt – Game of the Year Edition'), 'the witcher 3 wild hunt');
  assert.equal(normalizeTitle('Pokémon  Épée'), 'pokemon epee');
  assert.equal(normalizeTitle('Alan Wake 2 Standard Edition'), 'alan wake 2');
  assert.equal(normalizeTitle('DEATH STRANDING DIRECTOR’S CUT'), "death stranding director's cut");
  assert.equal(normalizeTitle('Sid Meier’s Civilization® VI: Definitive Edition'), "sid meier's civilization vi");
  assert.equal(normalizeTitle('Edition'), 'edition');
});

test('parseEpicCode accepte le code seul, entre guillemets, ou la réponse JSON entière', () => {
  const code = 'a'.repeat(32);
  assert.equal(parseEpicCode(code), code);
  assert.equal(parseEpicCode(` "${code}" `), code);
  assert.equal(parseEpicCode(JSON.stringify({ redirectUrl: 'x', authorizationCode: code, sid: null })), code);
  assert.equal(parseEpicCode('{pas du json'), null);
  assert.equal(parseEpicCode(''), null);
});

// --- client Epic, face à un faux serveur ---

type Call = { url: string; init?: RequestInit };
function server(routes: (url: URL, init?: RequestInit) => { status?: number; json: unknown }) {
  const calls: Call[] = [];
  const f = (async (input: any, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    const { status = 200, json } = routes(new URL(String(input)), init);
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { f, calls };
}

test('exchangeCode envoie le code en formulaire avec l’identifiant du lanceur', async () => {
  const { f, calls } = server(() => ({ json: { access_token: 'AT', refresh_token: 'RT', account_id: 'acc', displayName: 'Camille' } }));
  const s = await createEpic({ fetch: f }).exchangeCode('CODE');
  assert.deepEqual(s, { accessToken: 'AT', refreshToken: 'RT', accountId: 'acc', displayName: 'Camille' });
  assert.equal(calls[0].url, 'https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token');
  assert.equal(calls[0].init?.method, 'POST');
  assert.equal(String(calls[0].init?.body), 'grant_type=authorization_code&code=CODE&token_type=eg1');
  assert.match(new Headers(calls[0].init?.headers).get('authorization') ?? '', /^Basic /);
});

test('un jeton refusé lève EpicAuthError, une panne EpicUnavailableError', async () => {
  const refused = server(() => ({ status: 400, json: { errorCode: 'errors.com.epicgames.account.auth_token.invalid_refresh_token' } }));
  await assert.rejects(createEpic({ fetch: refused.f }).refresh('RT'), EpicAuthError);
  const down = server(() => ({ status: 503, json: {} }));
  await assert.rejects(createEpic({ fetch: down.f }).refresh('RT'), EpicUnavailableError);
  const dead = (async () => { throw new Error('réseau'); }) as unknown as typeof fetch;
  await assert.rejects(createEpic({ fetch: dead }).refresh('RT'), EpicUnavailableError);
});

test('library suit la pagination et écarte moteur, extensions, mods et entrées privées', async () => {
  const rec = (id: string, over: object = {}) => ({ namespace: 'ns', catalogItemId: id, appName: `app-${id}`, sandboxType: 'PUBLIC', ...over });
  const catalog: Record<string, object> = {
    jeu1: { title: 'Control', categories: [{ path: 'games' }] },
    jeu2: { title: 'Hades', categories: [{ path: 'games' }] },
    dlc: { title: 'Control: The Foundation', mainGameItem: { id: 'jeu1' } },
    mod: { title: 'Un mod', categories: [{ path: 'mods' }] },
  };
  const { f, calls } = server((url) => {
    if (url.pathname === '/library/api/public/items') {
      return url.searchParams.get('cursor')
        ? { json: { records: [rec('jeu2'), rec('dlc'), rec('mod'), rec('jeu1')], responseMetadata: {} } }
        : { json: { records: [rec('jeu1'), rec('moteur', { namespace: 'ue' }), rec('prive', { sandboxType: 'PRIVATE' }), rec('vieux', { appName: '1' }), { namespace: 'ns', catalogItemId: 'sansapp', sandboxType: 'PUBLIC' }], responseMetadata: { nextCursor: 'c2' } } };
    }
    const id = url.searchParams.get('id')!;
    return { json: catalog[id] ? { [id]: catalog[id] } : {} };
  });
  const games = await createEpic({ fetch: f }).library('AT');
  assert.deepEqual(games.sort((a, b) => a.id.localeCompare(b.id)), [{ id: 'jeu1', title: 'Control', launchRef: 'ns:jeu1:app-jeu1' }, { id: 'jeu2', title: 'Hades', launchRef: 'ns:jeu2:app-jeu2' }]);
  assert.ok(calls.every((c) => new Headers(c.init?.headers).get('authorization') === 'bearer AT'));
  assert.ok(!calls.some((c) => c.url.includes('moteur') || c.url.includes('prive')));
});

// --- routes ---

const SESSION: EpicSession = { accessToken: 'AT', refreshToken: 'RT-1', accountId: 'acc', displayName: 'CamilleEpic' };
type World = { r: Rig; library: { id: string; title: string; launchRef?: string }[]; refresh: () => Promise<EpicSession>; exact: Record<string, IgdbGame[]> };
function world(opts: { secretKey?: string | null } = {}): World {
  const w: World = { r: null as never, library: [], refresh: async () => ({ ...SESSION, refreshToken: 'RT-2' }), exact: {} };
  const epic: Epic = {
    loginUrl: 'https://epic.test/login',
    exchangeCode: async (code) => { if (code !== 'c'.repeat(32)) throw new EpicAuthError('refusé'); return SESSION; },
    refresh: () => w.refresh(),
    library: async () => w.library,
  };
  const igdb = fakeIgdb({ search: async () => [], searchExact: async (t) => w.exact[t] ?? [] });
  w.r = rig({ epic, igdb, secretKey: opts.secretKey === null ? undefined : opts.secretKey ?? 'clé-de-test' });
  return w;
}
async function done(r: Rig) {
  for (let i = 0; i < 300; i++) {
    const job = (await r.get('/api/sync/epic')).body;
    if (job && job.state !== 'running') return job;
    await new Promise((res) => setImmediate(res));
  }
  throw new Error('la synchro ne se termine pas');
}
const secretOf = (r: Rig) => (r.db.prepare("SELECT secret FROM links WHERE provider = 'epic'").get() as { secret: string }).secret;

test('relier Epic importe les titres reconnus sans ambiguïté et met les autres de côté', async () => {
  const w = world();
  w.library = [{ id: 'e1', title: 'Control™ Ultimate Edition' }, { id: 'e2', title: 'Prey' }, { id: 'e3', title: 'Inconnu' }];
  w.exact = { 'Control™ Ultimate Edition': [], Control: [g(1, 'Control'), g(2, 'Control: Ultimate Edition')], Prey: [g(3, 'Prey'), g(4, 'Prey')] };
  const link = await w.r.post('/api/links/epic', { code: JSON.stringify({ authorizationCode: 'c'.repeat(32) }) });
  assert.equal(link.status, 200, JSON.stringify(link.body));
  assert.deepEqual(link.body, { displayName: 'CamilleEpic' });
  const job = await done(w.r);
  assert.deepEqual([job.state, job.total, job.added, job.pending], ['done', 3, 1, 2]);
  const lib = (await w.r.get('/api/library')).body;
  assert.deepEqual(lib.map((e: any) => [e.game.name, e.ownerships[0].platform, e.ownerships[0].source]), [['Control', 'epic', 'epic']]);
  const pending = (await w.r.get('/api/pending')).body;
  assert.deepEqual(pending.map((p: any) => [p.title, p.candidates.length]), [['Inconnu', 0], ['Prey', 2]]);
  assert.deepEqual((await w.r.get('/api/links')).body.map((l: any) => [l.provider, l.label, l.lastError]), [['epic', 'CamilleEpic', null]]);
});

test('le jeton Epic n’est jamais en clair dans la base, et suit les renouvellements', async () => {
  const w = world();
  await w.r.post('/api/links/epic', { code: 'c'.repeat(32) });
  await done(w.r);
  const first = secretOf(w.r);
  assert.ok(!first.includes('RT-1'));
  assert.equal((await w.r.post('/api/sync/epic')).status, 200);
  await done(w.r);
  const { decrypt } = await import('./crypto.ts');
  assert.equal(decrypt(secretOf(w.r), 'clé-de-test'), 'RT-2');
  assert.ok(!JSON.stringify(w.r.db.prepare('SELECT * FROM links').all()).includes('RT-'));
});

test('un code Epic refusé répond 400 sans rien relier', async () => {
  const w = world();
  const res = await w.r.post('/api/links/epic', { code: 'mauvais' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'epic_code');
  assert.deepEqual((await w.r.get('/api/links')).body, []);
});

test('renouvellement refusé : 409 epic_reconnect, erreur notée, aucune fiche supprimée', async () => {
  const w = world();
  w.library = [{ id: 'e1', title: 'Control' }];
  w.exact = { Control: [g(1, 'Control')] };
  await w.r.post('/api/links/epic', { code: 'c'.repeat(32) });
  await done(w.r);
  w.refresh = async () => { throw new EpicAuthError('expiré'); };
  const res = await w.r.post('/api/sync/epic');
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'epic_reconnect');
  const [info] = (await w.r.get('/api/links')).body;
  assert.match(info.lastError, /Reconnecte/);
  assert.equal((await w.r.get('/api/library')).body.length, 1);
});

test('Epic en panne pendant le renouvellement : 503, rien n’est perdu', async () => {
  const w = world();
  await w.r.post('/api/links/epic', { code: 'c'.repeat(32) });
  await done(w.r);
  w.refresh = async () => { throw new EpicUnavailableError('panne'); };
  assert.equal((await w.r.post('/api/sync/epic')).status, 503);
  assert.equal((await w.r.get('/api/links')).body.length, 1);
});

test('une resynchro Epic ne recrée pas un jeu retiré et ne double rien', async () => {
  const w = world();
  w.library = [{ id: 'e1', title: 'Control' }, { id: 'e2', title: 'Hades' }];
  w.exact = { Control: [g(1, 'Control')], Hades: [g(2, 'Hades')] };
  await w.r.post('/api/links/epic', { code: 'c'.repeat(32) });
  await done(w.r);
  const lib = (await w.r.get('/api/library')).body;
  await w.r.del(`/api/entries/${lib.find((e: any) => e.game.name === 'Hades').id}`);
  await w.r.post('/api/sync/epic');
  const job = await done(w.r);
  assert.deepEqual([job.added, job.pending], [0, 0]);
  assert.deepEqual((await w.r.get('/api/library')).body.map((e: any) => e.game.name), ['Control']);
});

test('sans SECRET_KEY, Epic est désactivé', async () => {
  const w = world({ secretKey: null });
  assert.equal((await w.r.get('/api/me')).body.features.epic, false);
  assert.equal((await w.r.post('/api/links/epic', { code: 'c'.repeat(32) })).status, 503);
  assert.equal((await w.r.post('/api/sync/epic')).status, 503);
});

test('un jeu Epic reçoit son lien de lancement, même importé avant que le lien existe', async () => {
  const w = world();
  w.library = [{ id: 'e1', title: 'Control' }];
  w.exact = { Control: [g(1, 'Control')] };
  await w.r.post('/api/links/epic', { code: 'c'.repeat(32) });
  await done(w.r);
  assert.equal((await w.r.get('/api/library')).body[0].ownerships[0].launchUrl, null);
  w.library = [{ id: 'e1', title: 'Control', launchRef: 'ns:e1:Calluna' }];
  await w.r.post('/api/sync/epic');
  await done(w.r);
  assert.equal((await w.r.get('/api/library')).body[0].ownerships[0].launchUrl, 'com.epicgames.launcher://apps/ns%3Ae1%3ACalluna?action=launch&silent=true');
});
