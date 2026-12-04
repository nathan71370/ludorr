import { expect, test } from 'vitest';
import { authView, inviteFromHash, inviteLink } from './auth.ts';

test('le lien d’invitation porte son jeton dans l’adresse, et on le relit', () => {
  const link = inviteLink('https://jeux.exemple.fr', 'abc-DEF_123');
  expect(link).toBe('https://jeux.exemple.fr/#/rejoindre/abc-DEF_123');
  expect(inviteFromHash(new URL(link).hash)).toBe('abc-DEF_123');
  expect(inviteFromHash('#/membres')).toBeNull();
  expect(inviteFromHash('#/rejoindre/')).toBeNull();
});

test('l’écran affiché dépend de l’état du serveur et du lien', () => {
  expect(authView({ mode: 'local', setup: true })).toBe('setup');
  expect(authView({ mode: 'local', setup: false })).toBe('login');
  expect(authView({ mode: 'local', setup: false, invite: { valid: true, pseudo: null } })).toBe('join');
  expect(authView({ mode: 'local', setup: false, invite: { valid: true, pseudo: 'Sacha' } })).toBe('reset');
  expect(authView({ mode: 'local', setup: false, invite: { valid: false, pseudo: null } })).toBe('deadLink');
  // base vide : le premier compte passe avant tout lien
  expect(authView({ mode: 'local', setup: true, invite: { valid: false, pseudo: null } })).toBe('setup');
});
