import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig, type Rig } from './apptest.ts';
import { upsertGame } from './games.ts';
import { announceRecaps, notify } from './notifications.ts';
import type { PushSender } from './push.ts';

type Sent = { endpoint: string; payload: any; subject: string };
function world(result: (endpoint: string) => 'ok' | 'gone' = () => 'ok') {
  const sent: Sent[] = [];
  const push: PushSender = async (sub, payload, vapid) => { sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload), subject: vapid.subject }); return result(sub.endpoint); };
  const r = rig({ push, publicOrigin: 'https://ludorr.example' });
  return { r, sent };
}
const sub = (n: number) => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(10) } });
const settle = () => new Promise((res) => setImmediate(res));
async function own(r: Rig) {
  const gameId = upsertGame(r.db, { igdbId: null, name: 'Hades', coverImageId: null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, r.now());
  await r.post('/api/entries', { gameId, platforms: [{ platform: 'steam' }] });
}

test('la clé publique est créée une fois et ne change plus', async () => {
  const { r } = world();
  const a = (await r.get('/api/push/key')).body.publicKey;
  assert.match(a, /^[A-Za-z0-9_-]{80,}$/);
  assert.equal((await r.get('/api/push/key')).body.publicKey, a);
});

test('une notification part vers les appareils abonnés du membre, dans leur langue, et pas vers les autres', async () => {
  const { r, sent } = world();
  assert.equal((await r.post('/api/push/subscribe', sub(1))).status, 200);
  await r.app.request('/api/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json', 'accept-language': 'en' }, body: JSON.stringify(sub(2)) });
  r.as(2, 'Bob');
  await r.post('/api/push/subscribe', sub(3));
  notify(r.ctx, 1, 'recap', '2026');
  await settle();
  assert.deepEqual(sent.map((s) => [s.endpoint, s.payload.title, s.payload.url, s.subject]), [
    ['https://push.example/1', 'Ton bilan 2026 est prêt', '/#/bilan/2026', 'https://ludorr.example'],
    ['https://push.example/2', 'Your 2026 year in review is ready', '/#/bilan/2026', 'https://ludorr.example'],
  ]);
});

test('le même sujet n’est annoncé qu’une fois ; un appareil qui n’existe plus est oublié', async () => {
  const { r, sent } = world((e) => (e.endsWith('/1') ? 'gone' : 'ok'));
  await r.post('/api/push/subscribe', sub(1));
  await r.post('/api/push/subscribe', sub(2));
  notify(r.ctx, 1, 'recap', '2026');
  notify(r.ctx, 1, 'recap', '2026');
  await settle();
  assert.equal(sent.length, 2);
  assert.deepEqual((r.db.prepare('SELECT endpoint FROM push_subs').all() as any[]).map((x) => x.endpoint), ['https://push.example/2']);
});

test('se désabonner retire l’appareil ; une adresse qui n’est pas en https est refusée', async () => {
  const { r, sent } = world();
  await r.post('/api/push/subscribe', sub(1));
  assert.equal((await r.post('/api/push/unsubscribe', { endpoint: sub(1).endpoint })).status, 200);
  assert.equal((await r.post('/api/push/subscribe', { endpoint: 'http://push.example/x', keys: sub(1).keys })).status, 400);
  assert.equal((await r.post('/api/push/subscribe', { endpoint: 'https://push.example/y' })).status, 400);
  notify(r.ctx, 1, 'recap', '2026');
  await settle();
  assert.equal(sent.length, 0);
});

test('le 1er décembre, le bilan est annoncé à ceux qui ont des jeux, même s’ils n’ouvrent pas l’app', async () => {
  const { r, sent } = world();
  await own(r);
  await r.post('/api/push/subscribe', sub(1));
  r.as(2, 'Bob');
  await r.post('/api/push/subscribe', sub(2));
  announceRecaps(r.ctx);
  announceRecaps(r.ctx);
  await settle();
  assert.deepEqual(sent.map((s) => s.endpoint), ['https://push.example/1']);
});
