import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decrypt, encrypt } from './crypto.ts';

test('ce qui est chiffré se déchiffre avec la même clé', () => {
  const blob = encrypt('jeton-de-renouvellement', 'clé du serveur');
  assert.notEqual(blob, 'jeton-de-renouvellement');
  assert.ok(!blob.includes('jeton'));
  assert.equal(decrypt(blob, 'clé du serveur'), 'jeton-de-renouvellement');
});

test('deux chiffrements du même texte diffèrent', () => {
  assert.notEqual(encrypt('a', 'k'), encrypt('a', 'k'));
});

test('un blob altéré ou une mauvaise clé lèvent une erreur', () => {
  const blob = encrypt('secret', 'k');
  const parts = blob.split('.');
  const last = Buffer.from(parts[parts.length - 1], 'base64');
  last[0] ^= 1;
  parts[parts.length - 1] = last.toString('base64');
  assert.throws(() => decrypt(parts.join('.'), 'k'));
  assert.throws(() => decrypt(blob, 'autre'));
  assert.throws(() => decrypt('n’importe quoi', 'k'));
});
