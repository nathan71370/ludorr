import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './apptest.ts';
import { PLATFORMS } from './platforms.ts';

test('health répond sans session', async () => {
  const r = rig();
  r.setAuth({ status: 'signedOut' });
  const res = await r.get('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
});

test('/api/me exige une session', async () => {
  const r = rig();
  r.setAuth({ status: 'signedOut' });
  assert.equal((await r.get('/api/me')).status, 401);
});

test('/api/me décrit le membre et les fonctions disponibles', async () => {
  const r = rig();
  const res = await r.get('/api/me');
  assert.equal(res.status, 200);
  assert.equal(res.body.userId, 1);
  assert.equal(res.body.pseudo, 'Camille');
  assert.deepEqual(res.body.features, { igdb: false, steam: false, epic: false, llm: false, llmKeys: false, psn: false, xbox: false, nintendo: false, quest: false });
});

test('les plateformes : boutiques PC puis consoles par marque, dans un ordre fixe', () => {
  assert.deepEqual(PLATFORMS.map((p) => p.id), ['steam', 'epic', 'battlenet', 'xbox_pc', 'pc_other', 'xbox_series', 'xbox_one', 'xbox_360', 'xbox', 'ps5', 'ps4', 'ps3', 'ps2', 'ps1', 'ps_vita', 'psp', 'psp_go', 'switch2', 'switch', 'wii_u', 'wii', 'gamecube', 'n64', 'snes', 'nes', 'n3ds', 'dsi', 'ds', 'gba', 'gbc', 'gb', 'dreamcast', 'saturn', 'megadrive', 'master_system', 'game_gear', 'atari', 'quest', 'ios', 'android', 'other']);
});
test('chaque plateforme a un identifiant unique et une marque', () => {
  assert.equal(new Set(PLATFORMS.map((p) => p.id)).size, PLATFORMS.length);
  assert.ok(PLATFORMS.every((p) => p.name && p.short && p.family));
});
