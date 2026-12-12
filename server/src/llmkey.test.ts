import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './apptest.ts';
import { guessProvider, publicHttpsUrl, type LlmConfig } from './llmkey.ts';
import type { Interpreter } from './types.ts';

const ok: Interpreter = { interpret: async () => ({ genres: ['Racing'] }) };
const key = 'gsk_abcdefgh1234';

test('a member saves their key: it is tried, encrypted, and never sent back', async () => {
  const seen: LlmConfig[] = [];
  const r = rig({ secretKey: 's', llmFactory: (cfg) => { seen.push(cfg); return ok; } });
  assert.deepEqual((await r.get('/api/llm-key')).body, { available: true, exists: false, provider: null, model: null, baseUrl: null, hint: null });
  assert.equal((await r.get('/api/me')).body.features.llm, false);
  const res = await r.put('/api/llm-key', { key: ` ${key} ` });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { available: true, exists: true, provider: 'groq', model: null, baseUrl: null, hint: '…1234' });
  assert.deepEqual(seen[0], { provider: 'groq', apiKey: key, model: null, baseUrl: null });
  const row = r.db.prepare('SELECT secret FROM llm_keys WHERE user_id = 1').get() as { secret: string };
  assert.ok(!row.secret.includes(key));
  assert.equal((await r.get('/api/me')).body.features.llm, true);
});

test('the model can be changed without pasting the key again, but not the service', async () => {
  const seen: LlmConfig[] = [];
  const r = rig({ secretKey: 's', llmFactory: (cfg) => { seen.push(cfg); return ok; } });
  await r.put('/api/llm-key', { key: 'sk-ant-api03-abcdef' });
  const res = await r.put('/api/llm-key', { provider: 'anthropic', model: 'claude-haiku-5-5' });
  assert.deepEqual(res.body, { available: true, exists: true, provider: 'anthropic', model: 'claude-haiku-5-5', baseUrl: null, hint: '…cdef' });
  assert.deepEqual(seen.at(-1), { provider: 'anthropic', apiKey: 'sk-ant-api03-abcdef', model: 'claude-haiku-5-5', baseUrl: null });
  assert.equal((await r.put('/api/llm-key', { model: '' })).body.model, null);
  assert.equal((await r.put('/api/llm-key', { provider: 'groq' })).body.error, 'cle_invalide');
  r.as(2, 'Bob');
  assert.equal((await r.put('/api/llm-key', { model: 'claude-haiku-5-5' })).body.error, 'cle_invalide');
});

test('a key serves only its owner', async () => {
  let calls = 0;
  const r = rig({ secretKey: 's', llmFactory: () => ({ interpret: async () => { calls++; return { played: 'never' }; } }) });
  await r.put('/api/llm-key', { key });
  calls = 0;
  assert.equal((await r.post('/api/pick', { sentence: 'never played' })).body.source, 'llm');
  assert.equal(calls, 1);
  r.as(2, 'Bob');
  assert.equal((await r.get('/api/me')).body.features.llm, false);
  assert.equal((await r.get('/api/llm-key')).body.exists, false);
  assert.equal((await r.post('/api/pick', { sentence: 'never played' })).body.source, 'keywords');
  assert.equal(calls, 1);
});

test('a key the service refuses is not kept', async () => {
  const r = rig({ secretKey: 's', llmFactory: () => ({ interpret: async () => { throw new Error('401'); } }) });
  const res = await r.put('/api/llm-key', { key });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'cle_refusee');
  assert.equal((await r.get('/api/llm-key')).body.exists, false);
});

test('what is asked depends on the service', async () => {
  const r = rig({ secretKey: 's', llmFactory: () => ok });
  assert.equal((await r.put('/api/llm-key', { key: 'short' })).body.error, 'cle_invalide');
  assert.equal((await r.put('/api/llm-key', { key: 'sk-unknown-12345' })).body.error, 'fournisseur_inconnu');
  assert.equal((await r.put('/api/llm-key', { key: 'sk-unknown-12345', provider: 'custom', baseUrl: 'http://10.0.0.1/v1', model: 'm' })).body.error, 'adresse_invalide');
  assert.equal((await r.put('/api/llm-key', { key: 'sk-unknown-12345', provider: 'custom', baseUrl: 'https://api.openai.com/v1/' })).body.error, 'modele_requis');
  const res = await r.put('/api/llm-key', { key: 'sk-unknown-12345', provider: 'custom', baseUrl: 'https://api.openai.com/v1/', model: 'some-model' });
  assert.deepEqual(res.body, { available: true, exists: true, provider: 'custom', model: 'some-model', baseUrl: 'https://api.openai.com/v1', hint: '…2345' });
  assert.equal((await r.put('/api/llm-key', { key: 'sk-ant-api03-abcdef' })).body.provider, 'anthropic');
  assert.equal((await r.del('/api/llm-key')).body.exists, false);
});

test('without SECRET_KEY no key can be kept', async () => {
  const r = rig({ llmFactory: () => ok });
  assert.equal((await r.get('/api/llm-key')).body.available, false);
  assert.equal((await r.put('/api/llm-key', { key })).status, 503);
  assert.equal((await r.get('/api/me')).body.features.llmKeys, false);
});

test('the old instance key goes to the first administrator, once, and to nobody else', async () => {
  const built: LlmConfig[] = [];
  const r = rig({ secretKey: 's', legacyLlm: { apiKey: key, baseUrl: 'https://api.groq.com/openai/v1' }, llmFactory: (cfg) => { built.push(cfg); return ok; } });
  r.as(2, 'Bob');
  assert.equal((await r.get('/api/me')).body.features.llm, false);
  assert.equal((await r.post('/api/pick', { sentence: 'a racing game' })).body.source, 'keywords');
  r.setAuth({ status: 'ok', viewer: { userId: 1, pseudo: 'Camille', isAdmin: true } });
  assert.equal((await r.get('/api/me')).body.features.llm, true);
  assert.deepEqual((await r.get('/api/llm-key')).body, { available: true, exists: true, provider: 'groq', model: null, baseUrl: null, hint: '…1234' });
  await r.post('/api/pick', { sentence: 'a racing game' });
  assert.deepEqual(built, [{ provider: 'groq', apiKey: key, model: null, baseUrl: null }]);
  // Deleted on purpose: it does not come back.
  await r.del('/api/llm-key');
  assert.equal((await r.get('/api/me')).body.features.llm, false);
  r.setAuth({ status: 'ok', viewer: { userId: 3, pseudo: 'Alice', isAdmin: true } });
  assert.equal((await r.get('/api/me')).body.features.llm, false);
});

test('an old instance key for another service keeps its address and model', async () => {
  const r = rig({ secretKey: 's', legacyLlm: { apiKey: 'sk-x-12345678', baseUrl: 'http://ollama:11434/v1/', model: 'llama' }, llmFactory: () => ok });
  r.setAuth({ status: 'ok', viewer: { userId: 1, pseudo: 'Camille', isAdmin: true } });
  await r.get('/api/me');
  assert.deepEqual((await r.get('/api/llm-key')).body, { available: true, exists: true, provider: 'custom', model: 'llama', baseUrl: 'http://ollama:11434/v1', hint: '…5678' });
});

test('guessProvider and publicHttpsUrl', () => {
  assert.equal(guessProvider('gsk_x'), 'groq');
  assert.equal(guessProvider('sk-ant-x'), 'anthropic');
  assert.equal(guessProvider('sk-x'), null);
  assert.equal(publicHttpsUrl('https://api.openai.com/v1/'), 'https://api.openai.com/v1');
  for (const bad of ['http://api.openai.com/v1', 'https://localhost/v1', 'https://127.0.0.1/v1', 'https://[::1]/v1', 'https://ollama/v1', 'https://nas.local/v1', 'https://u:p@example.com/v1', 'nope']) assert.equal(publicHttpsUrl(bad), null, bad);
});
