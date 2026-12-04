import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './apptest.ts';
import { pack, unpack } from './i18n.ts';

const en = { 'accept-language': 'en' };

test('les messages d’erreur suivent la langue demandée, français par défaut', async () => {
  const r = rig();
  const post = (headers?: Record<string, string>) => r.app.request('/api/games/custom', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' }).then((x) => x.json());
  assert.deepEqual(await post(), { error: 'nom_requis', message: 'Donne un nom au jeu.' });
  assert.deepEqual(await post(en), { error: 'nom_requis', message: 'Give the game a name.' });
  assert.equal((await post({ 'accept-language': 'en-GB,en;q=0.9,fr;q=0.8' })).message, 'Give the game a name.');
  assert.equal((await post({ 'accept-language': 'de' })).message, 'Donne un nom au jeu.');
});

test('une erreur gardée en base se relit dans les deux langues, un ancien texte reste tel quel', () => {
  const stored = pack({ fr: 'Steam ne répond pas.', en: 'Steam is not responding.' });
  assert.equal(unpack(stored, 'fr'), 'Steam ne répond pas.');
  assert.equal(unpack(stored, 'en'), 'Steam is not responding.');
  assert.equal(unpack('Vieux message en français.', 'en'), 'Vieux message en français.');
  assert.equal(unpack('{pas du json', 'en'), '{pas du json');
  assert.equal(unpack(null, 'en'), null);
});
