import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnthropicInterpreter, providerOf } from './anthropic.ts';

const VOCAB = { genres: ['Simulator'], themes: [], modes: [], platforms: ['steam' as const] };
function fake(reply: unknown) {
  const calls: any[] = [];
  return { calls, client: { messages: { create: async (params: unknown) => { calls.push(params); return reply; } } } };
}

test('la phrase part chez Claude avec le vocabulaire de la bibliothèque, et sa réponse JSON revient en filtres', async () => {
  const f = fake({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Voici : {"genres":["Simulator"],"played":"never"}' }] });
  const filters = await createAnthropicInterpreter({ model: 'claude-opus-5-5', client: f.client }).interpret('une simu jamais jouée', VOCAB, '2026-12-07');
  assert.deepEqual(filters, { genres: ['Simulator'], played: 'never' });
  assert.equal(f.calls[0].model, 'claude-opus-5-5');
  assert.deepEqual(f.calls[0].messages, [{ role: 'user', content: 'une simu jamais jouée' }]);
  assert.match(f.calls[0].system, /Simulator/);
  assert.match(f.calls[0].system, /2026-12-07/);
});

test('un refus ou une réponse sans JSON lève une erreur, pour que les mots-clés prennent le relais', async () => {
  const refused = fake({ stop_reason: 'refusal', content: [] });
  await assert.rejects(createAnthropicInterpreter({ model: 'm', client: refused.client }).interpret('x', VOCAB, '2026-12-07'));
  const chatty = fake({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Je ne sais pas.' }] });
  await assert.rejects(createAnthropicInterpreter({ model: 'm', client: chatty.client }).interpret('x', VOCAB, '2026-12-07'));
});

test('le fournisseur se devine à la clé, et LLM_PROVIDER force le choix', () => {
  assert.equal(providerOf('sk-ant-abc'), 'anthropic');
  assert.equal(providerOf('gsk_abc'), 'openai');
  assert.equal(providerOf('gsk_abc', ' Claude '), 'anthropic');
  assert.equal(providerOf('sk-ant-abc', 'openai'), 'openai');
  assert.equal(providerOf('sk-ant-abc', ''), 'anthropic');
});
