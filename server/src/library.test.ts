import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, type Rig } from './apptest.ts';
import { upsertGame } from './games.ts';

export function game(r: Rig, name: string, extra: Partial<Parameters<typeof upsertGame>[1]> = {}): number {
  return upsertGame(r.db, { igdbId: null, name, coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null, ...extra }, r.now());
}
async function add(r: Rig, gameId: number, platforms: string[] = ['steam']): Promise<number> {
  const res = await r.post('/api/entries', { gameId, platforms: platforms.map((platform) => ({ platform })) });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.id;
}

test('noter un jeu le marque comme joué', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  const res = await r.patch(`/api/entries/${id}`, { rating: 7.5 });
  assert.equal(res.status, 200);
  assert.equal(res.body.rating, 7.5);
  assert.equal(res.body.played, true);
  assert.equal(res.body.neverPlayed, false);
  assert.equal(res.body.ratedAt, r.now());
});

test('une note hors pas de 0,5 ou hors bornes est refusée', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  for (const rating of [7.3, 11, -1, '8', true]) assert.equal((await r.patch(`/api/entries/${id}`, { rating })).status, 400, String(rating));
  assert.equal((await r.get('/api/library')).body[0].rating, null);
});

test('on peut retirer une note', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  await r.patch(`/api/entries/${id}`, { rating: 8 });
  const res = await r.patch(`/api/entries/${id}`, { rating: null });
  assert.equal(res.body.rating, null);
  assert.equal(res.body.ratedAt, null);
});

test('un avis vide redevient nul, un avis marque comme joué', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  assert.equal((await r.patch(`/api/entries/${id}`, { review: 'Génial' })).body.played, true);
  assert.equal((await r.patch(`/api/entries/${id}`, { review: '   ' })).body.review, null);
});

test('du temps de jeu sans note : joué, pas « jamais joué »', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  r.db.prepare('UPDATE ownerships SET playtime_minutes = 90 WHERE entry_id = ?').run(id);
  const [e] = (await r.get('/api/library')).body;
  assert.equal(e.played, true);
  assert.equal(e.neverPlayed, false);
});

test('ni note, ni avis, ni temps : jamais joué', async () => {
  const r = rig();
  await add(r, game(r, 'Hades'));
  const [e] = (await r.get('/api/library')).body;
  assert.equal(e.played, false);
  assert.equal(e.neverPlayed, true);
});

test('le même jeu sur deux plateformes fait une seule fiche', async () => {
  const r = rig();
  const g = game(r, 'Hades');
  const a = await add(r, g, ['steam']);
  const b = await add(r, g, ['ps5']);
  assert.equal(a, b);
  const lib = (await r.get('/api/library')).body;
  assert.equal(lib.length, 1);
  assert.deepEqual(lib[0].ownerships.map((o: any) => o.platform).sort(), ['ps5', 'steam']);
});

test('une plateforme inconnue ou un jeu inconnu est refusé', async () => {
  const r = rig();
  const g = game(r, 'Hades');
  assert.equal((await r.post('/api/entries', { gameId: g, platforms: [{ platform: 'minitel' }] })).status, 400);
  assert.equal((await r.post('/api/entries', { gameId: g, platforms: [] })).status, 400);
  assert.equal((await r.post('/api/entries', { gameId: 999, platforms: [{ platform: 'steam' }] })).status, 404);
});

test('« je ne l’ai plus » et « physique » se règlent par plateforme', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'), ['switch']);
  const res = await r.put(`/api/entries/${id}/ownerships/switch`, { stillOwned: false, physical: true });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.ownerships.map((o: any) => [o.platform, o.stillOwned, o.physical]), [['switch', false, true]]);
});

test('retirer la dernière plateforme garde la fiche et sa note', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  await r.patch(`/api/entries/${id}`, { rating: 9 });
  const res = await r.del(`/api/entries/${id}/ownerships/steam`);
  assert.equal(res.status, 200);
  const lib = (await r.get('/api/library')).body;
  assert.equal(lib.length, 1);
  assert.equal(lib[0].rating, 9);
  assert.deepEqual(lib[0].ownerships, []);
});

test('supprimer une fiche la retire de la bibliothèque', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  assert.equal((await r.del(`/api/entries/${id}`)).status, 200);
  assert.deepEqual((await r.get('/api/library')).body, []);
});

test('on ne modifie pas la fiche d’un autre membre', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  await r.patch(`/api/entries/${id}`, { rating: 9 });
  r.as(2, 'Bob');
  assert.equal((await r.patch(`/api/entries/${id}`, { rating: 1 })).status, 404);
  assert.equal((await r.put(`/api/entries/${id}/ownerships/steam`, { stillOwned: false })).status, 404);
  assert.equal((await r.del(`/api/entries/${id}/ownerships/steam`)).status, 404);
  assert.equal((await r.del(`/api/entries/${id}`)).status, 404);
  r.as(1, 'Camille');
  const [e] = (await r.get('/api/library')).body;
  assert.equal(e.rating, 9);
  assert.equal(e.ownerships[0].stillOwned, true);
});

test('on consulte la bibliothèque d’un membre, pas celle d’un inconnu', async () => {
  const r = rig();
  r.as(2, 'Bob');
  await add(r, game(r, 'Celeste'));
  r.as(1, 'Camille');
  const res = await r.get('/api/library?user=2');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((e: any) => e.game.name), ['Celeste']);
  assert.equal((await r.get('/api/library?user=99')).status, 404);
  assert.equal((await r.get('/api/library?user=abc')).status, 404);
});

test('2 000 fiches : une réponse rapide, sans requête par fiche', async () => {
  const r = rig();
  const insG = r.db.prepare("INSERT INTO games (name, genres, fetched_at) VALUES (?, '[\"RPG\"]', 0)");
  const insE = r.db.prepare('INSERT INTO entries (user_id, game_id, created_at, updated_at) VALUES (1, ?, 0, 0)');
  const insO = r.db.prepare("INSERT INTO ownerships (entry_id, platform) VALUES (?, 'steam')");
  for (let i = 0; i < 2000; i++) {
    const g = insG.run(`Jeu ${i}`).lastInsertRowid;
    insO.run(insE.run(g).lastInsertRowid);
  }
  let prepared = 0;
  const original = r.db.prepare.bind(r.db);
  r.db.prepare = ((sql: string) => { prepared++; return original(sql); }) as typeof r.db.prepare;
  const t = performance.now();
  const res = await r.get('/api/library');
  const ms = performance.now() - t;
  assert.equal(res.body.length, 2000);
  assert.ok(prepared <= 3, `${prepared} requêtes`);
  assert.ok(ms < 300, `${ms} ms`);
});

test('les avis des autres : ni le mien, ni ceux de non-membres, ni les fiches vides', async () => {
  const r = rig();
  const g = game(r, 'Hades');
  const mine = await add(r, g);
  await r.patch(`/api/entries/${mine}`, { rating: 9 });
  r.as(2, 'Bob');
  await r.patch(`/api/entries/${await add(r, g)}`, { rating: 6, review: 'Bof' });
  r.as(3, 'Alice');
  await add(r, g);
  r.as(42, 'Intrus');
  await r.patch(`/api/entries/${await add(r, g)}`, { rating: 1 });
  r.as(1, 'Camille');
  const res = await r.get(`/api/games/${g}/opinions`);
  assert.deepEqual(res.body, [{ userId: 2, pseudo: 'Bob', rating: 6, review: 'Bof' }]);
});

test('à l’ajout, on peut dire qu’on y a déjà joué', async () => {
  const r = rig();
  const yes = await r.post('/api/entries', { gameId: game(r, 'Hades'), platforms: [{ platform: 'steam' }], played: true });
  assert.equal(yes.body.played, true);
  assert.equal(yes.body.neverPlayed, false);
  const no = await r.post('/api/entries', { gameId: game(r, 'Celeste'), platforms: [{ platform: 'steam', stillOwned: false }] });
  assert.equal(no.body.played, false);
});

test('cocher « je ne l’ai plus » sur une fiche coche « j’y ai joué », qu’on peut décocher ensuite', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  const physical = await r.put(`/api/entries/${id}/ownerships/steam`, { physical: true });
  assert.equal(physical.body.played, false);
  const gone = await r.put(`/api/entries/${id}/ownerships/steam`, { stillOwned: false });
  assert.equal(gone.body.played, true);
  assert.equal((await r.patch(`/api/entries/${id}`, { played: false })).body.played, false);
  const back = await r.put(`/api/entries/${id}/ownerships/steam`, { stillOwned: true });
  assert.equal(back.body.played, false);
});

test('l’avancement : en cours, terminé, abandonné marquent comme joué ; à faire non', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  assert.equal((await r.get('/api/library')).body[0].progress, null);
  const backlog = await r.patch(`/api/entries/${id}`, { progress: 'backlog' });
  assert.equal(backlog.body.progress, 'backlog');
  assert.equal(backlog.body.played, false);
  for (const p of ['playing', 'finished', 'dropped']) {
    const res = await r.patch(`/api/entries/${id}`, { progress: p });
    assert.equal(res.body.progress, p);
    assert.equal(res.body.played, true);
  }
  assert.equal((await r.patch(`/api/entries/${id}`, { progress: null })).body.progress, null);
  assert.equal((await r.patch(`/api/entries/${id}`, { progress: 'presque' })).status, 400);
});

test('décocher « j’y ai joué » efface un avancement qui suppose d’avoir joué', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  await r.patch(`/api/entries/${id}`, { progress: 'finished' });
  const res = await r.patch(`/api/entries/${id}`, { played: false });
  assert.equal(res.body.played, false);
  assert.equal(res.body.progress, null);
});

test('une boutique en ligne n\'a pas de version physique : la case est ignorée', async () => {
  const r = rig();
  const res = await r.post('/api/entries', { gameId: game(r, 'Hades'), platforms: [{ platform: 'steam', physical: true }, { platform: 'switch', physical: true }] });
  assert.deepEqual(res.body.ownerships.map((o: any) => [o.platform, o.physical]), [['steam', false], ['switch', true]]);
  const put = await r.put(`/api/entries/${res.body.id}/ownerships/epic`, { physical: true });
  assert.equal(put.body.ownerships.find((o: any) => o.platform === 'epic').physical, false);
  const again = await r.put(`/api/entries/${res.body.id}/ownerships/steam`, { physical: true });
  assert.equal(again.body.ownerships.find((o: any) => o.platform === 'steam').physical, false);
});

test('« rangé » : un jeu sans fin auquel on ne joue plus ; il compte comme joué et ne fait pas de bruit dans le fil', async () => {
  const r = rig();
  const gameId = game(r, 'Call of Duty');
  const id = await add(r, gameId);
  const res = await r.patch(`/api/entries/${id}`, { progress: 'retired' });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.progress, res.body.played], ['retired', true]);
  r.as(2, 'Bob');
  assert.deepEqual((await r.get('/api/activity')).body.filter((a: any) => a.kind === 'progress'), []);
});

test('on saisit un temps de jeu à la main sur une plateforme, et on peut l\'effacer', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  const set = await r.put(`/api/entries/${id}/ownerships/steam`, { playtimeMinutes: 90 });
  assert.equal(set.body.ownerships[0].playtimeMinutes, 90);
  assert.equal(set.body.played, true);
  const kept = await r.put(`/api/entries/${id}/ownerships/steam`, { stillOwned: true });
  assert.equal(kept.body.ownerships[0].playtimeMinutes, 90);
  const cleared = await r.put(`/api/entries/${id}/ownerships/steam`, { playtimeMinutes: null });
  assert.equal(cleared.body.ownerships[0].playtimeMinutes, null);
});

test('un temps de jeu qui n\'est pas un nombre de minutes raisonnable est refusé', async () => {
  const r = rig();
  const id = await add(r, game(r, 'Hades'));
  for (const bad of [-5, 1.5, 'beaucoup', 60 * 100_001]) assert.equal((await r.put(`/api/entries/${id}/ownerships/steam`, { playtimeMinutes: bad })).status, 400);
});
