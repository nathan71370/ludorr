import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { rig, T0, type Rig } from './apptest.ts';
import { openDb, progressFromPlaytime } from './db.ts';
import { upsertGame } from './games.ts';
import { addOwnership, ensureEntry, libraryOf } from './library.ts';
import { importOwned, mergeGuessedDuplicates, ownedIds, ownedMatch } from './sync.ts';
import { IgdbUnavailableError } from './igdb.ts';
import { SteamProfilePrivateError } from './steam.ts';
import type { Igdb, IgdbGame, Steam, SteamGame } from './types.ts';

const ID = '76561198000000001';
const g = (igdbId: number, name: string): IgdbGame => ({ igdbId, name, coverImageId: `co${igdbId}`, releaseDate: null, genres: [], themes: [], modes: [], summary: null, platformHints: [] });
const PORTAL = g(72, 'Portal 2'), HADES = g(113112, 'Hades'), OBSCUR = g(999, 'Obscur Remake');

type World = { r: Rig; gate: Promise<void> | null; owned: SteamGame[]; known: Map<number, IgdbGame>; igdbCalls: number; failIgdbAt: number | null };
function world(): World {
  const w: World = { r: null as never, gate: null, owned: [], known: new Map([[620, PORTAL], [1145360, HADES]]), igdbCalls: 0, failIgdbAt: null };
  const steam: Steam = { resolve: async () => ID, ownedGames: async () => { await w.gate; return w.owned; } };
  const igdb: Igdb = {
    search: async (q) => (q === 'Obscur' ? [OBSCUR] : []),
    searchExact: async () => [],
    byIds: async (ids) => [PORTAL, HADES, OBSCUR].filter((x) => ids.includes(x.igdbId)),
    bySteamAppIds: async (ids) => {
      w.igdbCalls++;
      if (w.failIgdbAt === w.igdbCalls) throw new IgdbUnavailableError('panne');
      return new Map(ids.flatMap((id) => (w.known.has(id) ? [[id, w.known.get(id)!] as const] : [])));
    },
  };
  w.r = rig({ steam, igdb });
  return w;
}
const sg = (appId: number, name: string, playtimeMinutes = 0): SteamGame => ({ appId, name, playtimeMinutes, lastPlayedAt: null });

/** Lance une synchro et attend sa fin. */
async function sync(r: Rig, start = true) {
  if (start) await r.post('/api/sync/steam');
  for (let i = 0; i < 200; i++) {
    const job = (await r.get('/api/sync/steam')).body;
    if (job && job.state !== 'running') return job;
    await new Promise((res) => setImmediate(res));
  }
  throw new Error('la synchro ne se termine pas');
}
const names = async (r: Rig) => (await r.get('/api/library')).body.map((e: any) => e.game.name);

test('relier Steam importe la bibliothèque et met de côté ce qui n’est pas reconnu', async () => {
  const w = world();
  w.owned = [sg(620, 'Portal 2', 615), sg(1145360, 'Hades'), sg(555, 'Obscur')];
  const link = await w.r.post('/api/links/steam', { input: 'camille42' });
  assert.equal(link.status, 200);
  assert.equal(link.body.steamId, ID);
  const job = await sync(w.r, false);
  assert.deepEqual([job.state, job.total, job.added, job.pending], ['done', 3, 2, 1]);
  const lib = (await w.r.get('/api/library')).body;
  assert.deepEqual(lib.map((e: any) => e.game.name), ['Hades', 'Portal 2']);
  assert.deepEqual(lib[1].ownerships, [{ platform: 'steam', source: 'steam', stillOwned: true, physical: false, playtimeMinutes: 615, lastPlayedAt: null, launchUrl: 'steam://nav/games/details/620' }]);
  const pending = (await w.r.get('/api/pending')).body;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].title, 'Obscur');
  assert.deepEqual(pending[0].candidates.map((c: any) => c.name), ['Obscur Remake']);
  const [info] = (await w.r.get('/api/links')).body;
  assert.equal(info.provider, 'steam');
  assert.equal(info.lastSyncAt, w.r.now());
});

test('un profil privé est refusé avec une explication', async () => {
  const w = world();
  const r = rig({ igdb: {} as Igdb, steam: { resolve: async () => ID, ownedGames: async () => { throw new SteamProfilePrivateError(); } } });
  const res = await r.post('/api/links/steam', { input: ID });
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'steam_private');
  assert.deepEqual((await r.get('/api/links')).body, []);
  void w;
});

test('resynchroniser garde les notes, met à jour les temps, ne ramène pas un jeu supprimé', async () => {
  const w = world();
  w.owned = [sg(620, 'Portal 2', 10), sg(1145360, 'Hades', 20)];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const lib = (await w.r.get('/api/library')).body;
  const hades = lib.find((e: any) => e.game.name === 'Hades');
  const portal = lib.find((e: any) => e.game.name === 'Portal 2');
  await w.r.patch(`/api/entries/${hades.id}`, { rating: 9.5, review: 'Top' });
  await w.r.del(`/api/entries/${portal.id}`);
  w.owned = [sg(620, 'Portal 2', 999), sg(1145360, 'Hades', 300)];
  const job = await sync(w.r);
  assert.deepEqual([job.state, job.added, job.updated], ['done', 0, 1]);
  const after = (await w.r.get('/api/library')).body;
  assert.deepEqual(after.map((e: any) => e.game.name), ['Hades']);
  assert.equal(after[0].rating, 9.5);
  assert.equal(after[0].review, 'Top');
  assert.equal(after[0].ownerships[0].playtimeMinutes, 300);
});

test('retirer la plateforme Steam d’une fiche tient aussi après une resynchro', async () => {
  const w = world();
  w.owned = [sg(620, 'Portal 2')];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const [e] = (await w.r.get('/api/library')).body;
  await w.r.del(`/api/entries/${e.id}/ownerships/steam`);
  await sync(w.r);
  assert.deepEqual((await w.r.get('/api/library')).body[0].ownerships, []);
});

test('un jeu déjà ajouté à la main sur PS5 puis importé de Steam reste une seule fiche', async () => {
  const w = world();
  const { gameId } = (await w.r.post('/api/games', { igdbId: 113112 })).body;
  const e = (await w.r.post('/api/entries', { gameId, platforms: [{ platform: 'ps5' }] })).body;
  await w.r.patch(`/api/entries/${e.id}`, { rating: 8 });
  w.owned = [sg(1145360, 'Hades', 60)];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const lib = (await w.r.get('/api/library')).body;
  assert.equal(lib.length, 1);
  assert.equal(lib[0].rating, 8);
  assert.deepEqual(lib[0].ownerships.map((o: any) => o.platform), ['ps5', 'steam']);
});

test('résoudre un titre en attente crée la fiche ; il ne revient pas à la synchro suivante', async () => {
  const w = world();
  w.owned = [sg(555, 'Obscur', 42)];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const [p] = (await w.r.get('/api/pending')).body;
  const res = await w.r.post(`/api/pending/${p.id}/resolve`, { igdbId: 999 });
  assert.equal(res.status, 200);
  assert.equal(res.body.game.name, 'Obscur Remake');
  assert.equal(res.body.ownerships[0].playtimeMinutes, 42);
  assert.deepEqual((await w.r.get('/api/pending')).body, []);
  const job = await sync(w.r);
  assert.deepEqual([job.added, job.pending], [0, 0]);
  assert.deepEqual(await names(w.r), ['Obscur Remake']);
});

test('garder un titre en attente tel quel l’ajoute sous son nom Steam, avec sa jaquette Steam', async () => {
  const w = world();
  w.owned = [sg(555, 'Obscur')];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const [p] = (await w.r.get('/api/pending')).body;
  const res = await w.r.post(`/api/pending/${p.id}/resolve`, { asIs: true });
  assert.equal(res.body.game.name, 'Obscur');
  assert.equal(res.body.game.coverImageId, 'steam:555');
});

test('ignorer un titre en attente l’exclut des synchros suivantes', async () => {
  const w = world();
  w.owned = [sg(555, 'Obscur')];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const [p] = (await w.r.get('/api/pending')).body;
  assert.equal((await w.r.post(`/api/pending/${p.id}/ignore`)).status, 200);
  await sync(w.r);
  assert.deepEqual((await w.r.get('/api/pending')).body, []);
});

test('on ne touche pas aux titres en attente d’un autre membre', async () => {
  const w = world();
  w.owned = [sg(555, 'Obscur')];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const [p] = (await w.r.get('/api/pending')).body;
  w.r.as(2, 'Bob');
  assert.equal((await w.r.post(`/api/pending/${p.id}/ignore`)).status, 404);
  assert.equal((await w.r.post(`/api/pending/${p.id}/resolve`, { igdbId: 999 })).status, 404);
});

test('IGDB tombe en cours de route : ce qui est importé reste, et on peut relancer', async () => {
  const w = world();
  w.owned = Array.from({ length: 450 }, (_, i) => sg(10_000 + i, `Jeu ${i}`));
  for (const s of w.owned) w.known.set(s.appId, g(s.appId, s.name));
  w.failIgdbAt = 2;
  await w.r.post('/api/links/steam', { input: ID });
  const job = await sync(w.r, false);
  assert.equal(job.state, 'error');
  assert.match(job.error, /base de jeux/i);
  const kept = (await w.r.get('/api/library')).body.length;
  assert.ok(kept > 0 && kept < 450, `${kept} fiches`);
  assert.match((await w.r.get('/api/links')).body[0].lastError, /base de jeux/i);
  w.failIgdbAt = null;
  const again = await sync(w.r);
  assert.equal(again.state, 'done');
  assert.equal((await w.r.get('/api/library')).body.length, 450);
});

test('deux demandes de synchro de suite : une seule tourne', async () => {
  const w = world();
  w.owned = [sg(620, 'Portal 2')];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  let open!: () => void;
  w.gate = new Promise((res) => { open = res; });
  const a = await w.r.post('/api/sync/steam');
  const b = await w.r.post('/api/sync/steam');
  assert.equal(a.body.state, 'running');
  assert.equal(a.body.id, b.body.id);
  open();
  assert.equal((await sync(w.r, false)).state, 'done');
});

test('synchroniser sans compte relié est refusé', async () => {
  const w = world();
  assert.equal((await w.r.post('/api/sync/steam')).status, 409);
});

test('délier Steam garde les jeux', async () => {
  const w = world();
  w.owned = [sg(620, 'Portal 2')];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  assert.equal((await w.r.del('/api/links/steam')).status, 200);
  assert.deepEqual((await w.r.get('/api/links')).body, []);
  assert.deepEqual(await names(w.r), ['Portal 2']);
});

// --- relecture finale ---

test('deux identifiants Steam pour un même jeu : une seule fiche, stable d’une synchro à l’autre', async () => {
  const w = world();
  w.known.set(10180, HADES).set(10190, HADES);
  w.owned = [sg(10180, 'Hades', 900), sg(10190, 'Hades Multijoueur', 100)];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const calls = w.igdbCalls;
  const first = (await w.r.get('/api/library')).body;
  assert.equal(first.length, 1);
  assert.equal(first[0].ownerships[0].playtimeMinutes, 900);
  const job = await sync(w.r);
  assert.equal(job.added, 0);
  assert.equal(w.igdbCalls, calls, 'aucun identifiant ne redevient « nouveau »');
  assert.equal((await w.r.get('/api/library')).body[0].ownerships[0].playtimeMinutes, 900);
});

test('deux identifiants Steam pour un même jeu : supprimé, il ne revient pas', async () => {
  const w = world();
  w.known.set(10180, HADES).set(10190, HADES);
  w.owned = [sg(10180, 'Hades', 900), sg(10190, 'Hades Multijoueur', 100)];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const [entry] = (await w.r.get('/api/library')).body;
  await w.r.patch(`/api/entries/${entry.id}`, { rating: 9 });
  await w.r.del(`/api/entries/${entry.id}`);
  await sync(w.r);
  assert.deepEqual(await names(w.r), []);
});

test('deux identifiants Steam pour un même jeu : retirer la plateforme les écarte tous les deux', async () => {
  const w = world();
  w.known.set(10180, HADES).set(10190, HADES);
  w.owned = [sg(10180, 'Hades'), sg(10190, 'Hades Multijoueur')];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const [entry] = (await w.r.get('/api/library')).body;
  await w.r.del(`/api/entries/${entry.id}/ownerships/steam`);
  await sync(w.r);
  assert.deepEqual((await w.r.get('/api/library')).body[0].ownerships, []);
});

test('une recherche de candidats qui échoue pour un titre n’arrête pas la synchro', async () => {
  const steam: Steam = { resolve: async () => ID, ownedGames: async () => [sg(1, 'Cassé\\'), sg(620, 'Portal 2')] };
  const igdb: Igdb = {
    search: async () => { throw new IgdbUnavailableError('requête refusée'); },
    searchExact: async () => [], byIds: async () => [],
    bySteamAppIds: async (ids) => new Map(ids.includes(620) ? [[620, PORTAL]] : []),
  };
  const r = rig({ steam, igdb });
  await r.post('/api/links/steam', { input: ID });
  const job = await sync(r, false);
  assert.deepEqual([job.state, job.added, job.pending], ['done', 1, 1]);
  assert.deepEqual((await r.get('/api/pending')).body.map((p: any) => [p.title, p.candidates]), [['Cassé\\', []]]);
});

// ---- même jeu chez Steam et chez Epic : la base de jeux a parfois deux fiches du même nom ----

const GTA = g(1020, 'Grand Theft Auto V'), GTA_BIS = g(134709, 'Grand Theft Auto V');
const fresh = () => ({ db: openDb(':memory:'), now: () => T0 });
const lib = (db: DatabaseSync) => libraryOf(db, 1).map((e) => ({ igdb: e.game.igdbId, rating: e.rating, played: e.played, platforms: e.ownerships.map((o) => o.platform).sort() }));

test('Steam puis Epic rapproché sur une autre fiche du même nom : une seule fiche, celle de Steam', () => {
  const d = fresh();
  importOwned(d, 1, 'steam', [{ externalId: '271590', title: 'Grand Theft Auto V', match: GTA, candidates: [], playtimeMinutes: 120 }]);
  importOwned(d, 1, 'epic', [{ externalId: 'e1', title: 'Grand Theft Auto V', match: GTA_BIS, candidates: [] }]);
  assert.equal(mergeGuessedDuplicates(d.db, 1), 1);
  assert.deepEqual(lib(d.db), [{ igdb: 1020, rating: null, played: true, platforms: ['epic', 'steam'] }]);
  assert.deepEqual([...ownedIds(d.db, 1, 'epic').keys()], ['e1']);
});

test('Epic d’abord, Steam ensuite : même résultat, et la note posée sur la fiche Epic est gardée', () => {
  const d = fresh();
  importOwned(d, 1, 'epic', [{ externalId: 'e1', title: 'Grand Theft Auto V', match: GTA_BIS, candidates: [] }]);
  d.db.prepare('UPDATE entries SET rating = 9, review = ?, played = 1 WHERE user_id = 1').run('Un classique');
  importOwned(d, 1, 'steam', [{ externalId: '271590', title: 'Grand Theft Auto V', match: GTA, candidates: [] }]);
  mergeGuessedDuplicates(d.db, 1);
  assert.deepEqual(lib(d.db), [{ igdb: 1020, rating: 9, played: true, platforms: ['epic', 'steam'] }]);
  assert.equal(libraryOf(d.db, 1)[0].review, 'Un classique');
});

test('deux jeux du même nom ajoutés à la main (un remake et son original) ne sont pas fusionnés', () => {
  const d = fresh();
  for (const [game, platform] of [[g(1, 'Resident Evil 4'), 'gamecube'], [g(2, 'Resident Evil 4'), 'ps5']] as const) {
    const { id } = ensureEntry(d.db, 1, upsertGame(d.db, { ...game, platformHints: undefined } as never, T0), T0);
    addOwnership(d.db, id, { platform });
  }
  assert.equal(mergeGuessedDuplicates(d.db, 1), 0);
  assert.equal(lib(d.db).length, 2);
});

test('la fusion ne regarde que les fiches du membre demandé', () => {
  const d = fresh();
  importOwned(d, 1, 'steam', [{ externalId: '271590', title: 'Grand Theft Auto V', match: GTA, candidates: [] }]);
  importOwned(d, 2, 'epic', [{ externalId: 'e1', title: 'Grand Theft Auto V', match: GTA_BIS, candidates: [] }]);
  assert.equal(mergeGuessedDuplicates(d.db, 1), 0);
  assert.equal(libraryOf(d.db, 2).length, 1);
});

test('la fusion tient après coup : resynchroniser Epic ne recrée pas la seconde fiche', async () => {
  const d = fresh();
  importOwned(d, 1, 'steam', [{ externalId: '271590', title: 'Grand Theft Auto V', match: GTA, candidates: [] }]);
  importOwned(d, 1, 'epic', [{ externalId: 'e1', title: 'Grand Theft Auto V', match: GTA_BIS, candidates: [] }]);
  mergeGuessedDuplicates(d.db, 1);
  assert.equal(ownedIds(d.db, 1, 'epic').has('e1'), true);
});

test('Epic : un titre que le membre a déjà sous ce nom rejoint sa fiche sans passer par la recherche', () => {
  const d = fresh();
  importOwned(d, 1, 'steam', [{ externalId: '271590', title: 'Grand Theft Auto V', match: GTA, candidates: [] }]);
  assert.equal(ownedMatch(d.db, 1, 'Grand Theft Auto V')?.igdbId, 1020);
  assert.equal(ownedMatch(d.db, 1, 'grand theft auto v™')?.igdbId, 1020);
  assert.equal(ownedMatch(d.db, 1, 'Grand Theft Auto IV'), null);
  assert.equal(ownedMatch(d.db, 2, 'Grand Theft Auto V'), null);
});

// ---- sources qui couvrent plusieurs machines (PlayStation, Xbox…) : la plateforme vient du jeu, pas de la source ----

const ASTRO = g(9001, 'Astro Bot'), TLOU = g(9002, 'The Last of Us Part I');

test('un jeu importé de PlayStation prend la console du jeu, et garde sa source pour les resynchros', () => {
  const d = fresh();
  importOwned(d, 1, 'psn', [{ externalId: 'PPSA01_00', title: 'ASTRO BOT', match: ASTRO, candidates: [], platform: 'ps5', playtimeMinutes: 90 }]);
  const [e] = libraryOf(d.db, 1);
  assert.deepEqual(e.ownerships.map((o) => [o.platform, o.source, o.playtimeMinutes]), [['ps5', 'psn', 90]]);
  assert.deepEqual([...ownedIds(d.db, 1, 'psn').keys()], ['PPSA01_00']);
});

test('le même jeu en version PS4 et PS5 : une fiche, deux consoles', () => {
  const d = fresh();
  importOwned(d, 1, 'psn', [
    { externalId: 'CUSA1_00', title: 'The Last of Us', match: TLOU, candidates: [], platform: 'ps4', playtimeMinutes: 600 },
    { externalId: 'PPSA2_00', title: 'The Last of Us', match: TLOU, candidates: [], platform: 'ps5', playtimeMinutes: 30 },
  ]);
  const lib1 = libraryOf(d.db, 1);
  assert.equal(lib1.length, 1);
  assert.deepEqual(lib1[0].ownerships.map((o) => [o.platform, o.playtimeMinutes]).sort(), [['ps4', 600], ['ps5', 30]]);
});

test('un jeu déjà ajouté à la main sur PS5 puis importé de PlayStation : même ligne, le temps de jeu arrive', () => {
  const d = fresh();
  const { id } = ensureEntry(d.db, 1, upsertGame(d.db, { ...ASTRO, platformHints: undefined } as never, T0), T0);
  addOwnership(d.db, id, { platform: 'ps5', physical: true });
  importOwned(d, 1, 'psn', [{ externalId: 'PPSA01_00', title: 'ASTRO BOT', match: ASTRO, candidates: [], platform: 'ps5', playtimeMinutes: 90 }]);
  const [e] = libraryOf(d.db, 1);
  assert.deepEqual(e.ownerships.map((o) => [o.platform, o.physical, o.playtimeMinutes]), [['ps5', true, 90]]);
});

test('un titre PlayStation non reconnu attend avec sa console, et la garde quand on le résout', async () => {
  const w = world();
  importOwned({ db: w.r.db, now: () => T0 }, 1, 'psn', [{ externalId: 'PPSA9_00', title: 'Obscur', match: null, candidates: [OBSCUR], platform: 'ps5', playtimeMinutes: 12 }]);
  const [p] = (await w.r.get('/api/pending')).body;
  assert.equal(p.source, 'psn');
  const e = (await w.r.post(`/api/pending/${p.id}/resolve`, { igdbId: 999 })).body;
  assert.deepEqual(e.ownerships.map((o: any) => [o.platform, o.source, o.playtimeMinutes]), [['ps5', 'psn', 12]]);
});

const DAY = 86_400_000;
const progressOf = async (r: Rig) => Object.fromEntries((await r.get('/api/library')).body.map((e: any) => [e.game.name, e.progress]));

test('un jeu lancé ces derniers jours passe tout seul en « en cours », pas un jeu lancé il y a longtemps', async () => {
  const w = world();
  w.owned = [{ ...sg(620, 'Portal 2', 615), lastPlayedAt: T0 - 3 * DAY }, { ...sg(1145360, 'Hades', 300), lastPlayedAt: T0 - 60 * DAY }];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  assert.deepEqual(await progressOf(w.r), { Hades: null, 'Portal 2': 'playing' });
  w.r.as(2, 'Bob');
  assert.deepEqual((await w.r.get('/api/activity')).body.map((a: any) => [a.game.name, a.kind, a.value]), [['Portal 2', 'progress', 'playing']]);
});

test('l’avancement automatique ne réécrit jamais un statut posé à la main, sauf « à faire »', async () => {
  const w = world();
  w.owned = [sg(620, 'Portal 2', 615), sg(1145360, 'Hades', 300)];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const lib = (await w.r.get('/api/library')).body;
  await w.r.patch(`/api/entries/${lib[0].id}`, { progress: 'backlog' });
  await w.r.patch(`/api/entries/${lib[1].id}`, { progress: 'finished' });
  w.r.advance(DAY);
  w.owned = [{ ...sg(620, 'Portal 2', 700), lastPlayedAt: w.r.now() - 1000 }, { ...sg(1145360, 'Hades', 400), lastPlayedAt: w.r.now() - 1000 }];
  await sync(w.r);
  assert.deepEqual(await progressOf(w.r), { Hades: 'playing', 'Portal 2': 'finished' });
});

test('un statut retiré à la main ne revient pas tant que le jeu n’a pas été relancé', async () => {
  const w = world();
  w.owned = [{ ...sg(620, 'Portal 2', 615), lastPlayedAt: T0 - DAY }];
  await w.r.post('/api/links/steam', { input: ID });
  await sync(w.r, false);
  const [e] = (await w.r.get('/api/library')).body;
  await w.r.patch(`/api/entries/${e.id}`, { progress: null });
  await sync(w.r);
  assert.deepEqual(await progressOf(w.r), { 'Portal 2': null });
  w.r.advance(DAY);
  w.owned = [{ ...sg(620, 'Portal 2', 700), lastPlayedAt: w.r.now() - 1000 }];
  await sync(w.r);
  assert.deepEqual(await progressOf(w.r), { 'Portal 2': 'playing' });
});

test('reprise unique : un jeu noté, sans statut, avec du temps de jeu passe en « en cours »', () => {
  const db = openDb(':memory:');
  const mk = (name: string, over: { rating?: number | null; progress?: string | null; minutes?: number | null }) => {
    const { id } = ensureEntry(db, 1, upsertGame(db, { igdbId: null, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, T0), T0);
    addOwnership(db, id, { platform: 'steam', source: 'steam', externalId: name, playtimeMinutes: over.minutes ?? null });
    db.prepare('UPDATE entries SET rating = ?, progress = ? WHERE id = ?').run(over.rating ?? null, over.progress ?? null, id);
  };
  mk('Noté et joué', { rating: 8, minutes: 120 });
  mk('Déjà terminé', { rating: 9, minutes: 300, progress: 'finished' });
  mk('Noté sans temps', { rating: 6 });
  mk('Joué sans note', { minutes: 50 });
  const state = () => Object.fromEntries(libraryOf(db, 1).map((e) => [e.game.name, e.progress]));
  progressFromPlaytime(db);
  assert.equal(state()['Noté et joué'], null, 'la reprise a déjà eu lieu à l’ouverture de la base : elle ne rejoue pas');
  db.prepare("DELETE FROM meta WHERE key = 'progress_from_playtime'").run();
  progressFromPlaytime(db);
  assert.deepEqual(state(), { 'Déjà terminé': 'finished', 'Joué sans note': null, 'Noté et joué': 'playing', 'Noté sans temps': null });
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM activity').get() as { n: number }).n, 0);
  db.prepare("UPDATE entries SET progress = NULL WHERE progress = 'playing'").run();
  progressFromPlaytime(db);
  assert.equal(state()['Noté et joué'], null);
});

test('a game matched by its title does not pass for checked: its sagas are still to be asked', () => {
  const d = rig();
  const id = upsertGame(d.db, { igdbId: 1020, name: 'Grand Theft Auto V', coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, d.now());
  d.db.prepare('INSERT INTO entries (user_id, game_id, created_at, updated_at) VALUES (1, ?, 0, 0)').run(id);
  const match = ownedMatch(d.db, 1, 'Grand Theft Auto V')!;
  const { platformHints: _hints, ...game } = match;
  upsertGame(d.db, game, d.now());
  assert.equal((d.db.prepare('SELECT sagas_checked_at AS c FROM games WHERE id = ?').get(id) as { c: number | null }).c, null);
});
