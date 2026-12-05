import test from 'node:test';
import assert from 'node:assert/strict';
import { launchUrl } from './launch.ts';

const own = (o: Partial<Parameters<typeof launchUrl>[0]>) => ({ platform: 'steam' as const, source: 'manual' as const, externalId: null, launchRef: null, stillOwned: true, physical: false, ...o });

test('un jeu importé de Steam s\'ouvre sur sa page dans la bibliothèque Steam', () => {
  assert.equal(launchUrl(own({ source: 'steam', externalId: '620' }), 'Portal 2'), 'steam://nav/games/details/620');
});

test('un jeu Steam ajouté à la main s\'ouvre sur une recherche dans Steam', () => {
  assert.equal(launchUrl(own({}), 'Portal 2: Édition & co'), 'steam://openurl/https://store.steampowered.com/search/?term=Portal%202%3A%20%C3%89dition%20%26%20co');
});

test('un identifiant Steam qui n\'est pas un nombre ne finit jamais dans le lien', () => {
  assert.equal(launchUrl(own({ source: 'steam', externalId: '620/../x' }), 'Portal 2'), 'steam://openurl/https://store.steampowered.com/search/?term=Portal%202');
});

test('un jeu Epic se lance avec ses trois identifiants', () => {
  assert.equal(launchUrl(own({ platform: 'epic', source: 'epic', externalId: 'cat1', launchRef: 'fn:cat1:Fortnite' }), 'Fortnite'), 'com.epicgames.launcher://apps/fn%3Acat1%3AFortnite?action=launch&silent=true');
});

test('un jeu Epic dont on ne connaît pas les identifiants n\'a pas de lien', () => {
  assert.equal(launchUrl(own({ platform: 'epic', source: 'epic', externalId: 'cat1' }), 'Fortnite'), null);
  assert.equal(launchUrl(own({ platform: 'epic', launchRef: 'pas-trois-morceaux' }), 'Fortnite'), null);
});

test('un jeu Xbox sur PC s\'ouvre par son identifiant de titre, en hexadécimal', () => {
  assert.equal(launchUrl(own({ platform: 'xbox_pc', source: 'xbox', externalId: '1717113201' }), 'Forza Horizon 5'), 'ms-xbl-66591171://');
  assert.equal(launchUrl(own({ platform: 'xbox_pc', source: 'xbox', externalId: '255' }), 'X'), 'ms-xbl-000000ff://');
  assert.equal(launchUrl(own({ platform: 'xbox_pc' }), 'Forza Horizon 5'), null);
});

test('un jeu Battle.net connu se lance par son code, quel que soit le sous-titre', () => {
  assert.equal(launchUrl(own({ platform: 'battlenet' }), 'Diablo IV'), 'battlenet://Fen');
  assert.equal(launchUrl(own({ platform: 'battlenet' }), 'Overwatch 2'), 'battlenet://Pro');
  assert.equal(launchUrl(own({ platform: 'battlenet' }), 'StarCraft II: Wings of Liberty'), 'battlenet://S2');
  assert.equal(launchUrl(own({ platform: 'battlenet' }), 'Diablo II: Resurrected'), 'battlenet://OSI');
  assert.equal(launchUrl(own({ platform: 'battlenet' }), 'Un jeu inconnu'), null);
});

test('pas de lien pour une console, un jeu en boîte ou un jeu qu\'on n\'a plus', () => {
  assert.equal(launchUrl(own({ platform: 'ps5' }), 'Astro Bot'), null);
  assert.equal(launchUrl(own({ source: 'steam', externalId: '620', physical: true }), 'Portal 2'), null);
  assert.equal(launchUrl(own({ source: 'steam', externalId: '620', stillOwned: false }), 'Portal 2'), null);
});
