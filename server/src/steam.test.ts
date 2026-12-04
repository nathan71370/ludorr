import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSteam, SteamNotFoundError, SteamProfilePrivateError } from './steam.ts';

const ID = '76561198000000001';
function steam(respond: (url: URL) => unknown) {
  const urls: URL[] = [];
  const f = (async (input: any) => { const u = new URL(String(input)); urls.push(u); return Response.json(respond(u)); }) as typeof fetch;
  return { steam: createSteam({ apiKey: 'KEY', fetch: f }), urls };
}

test('un SteamID64 ou une URL de profil numérique se résout sans appel', async () => {
  const s = steam(() => ({}));
  assert.equal(await s.steam.resolve(ID), ID);
  assert.equal(await s.steam.resolve(`https://steamcommunity.com/profiles/${ID}/`), ID);
  assert.equal(s.urls.length, 0);
});

test('un pseudo personnalisé, nu ou en URL, passe par ResolveVanityURL', async () => {
  const s = steam(() => ({ response: { success: 1, steamid: ID } }));
  assert.equal(await s.steam.resolve('https://steamcommunity.com/id/camille42/'), ID);
  assert.equal(await s.steam.resolve(' camille42 '), ID);
  assert.equal(s.urls[0].searchParams.get('vanityurl'), 'camille42');
  assert.equal(s.urls[1].searchParams.get('vanityurl'), 'camille42');
});

test('un pseudo inconnu est signalé', async () => {
  const s = steam(() => ({ response: { success: 42 } }));
  await assert.rejects(s.steam.resolve('personne'), SteamNotFoundError);
});

test('les jeux possédés sont traduits', async () => {
  const s = steam(() => ({ response: { game_count: 2, games: [{ appid: 620, name: 'Portal 2', playtime_forever: 615, rtime_last_played: 1700000000 }, { appid: 730, name: 'CS2', playtime_forever: 0, rtime_last_played: 0 }] } }));
  assert.deepEqual(await s.steam.ownedGames(ID), [
    { appId: 620, name: 'Portal 2', playtimeMinutes: 615, lastPlayedAt: 1700000000000 },
    { appId: 730, name: 'CS2', playtimeMinutes: 0, lastPlayedAt: null },
  ]);
  assert.equal(s.urls[0].searchParams.get('include_played_free_games'), '1');
});

test('un profil privé (réponse sans liste de jeux) est signalé', async () => {
  const s = steam(() => ({ response: {} }));
  await assert.rejects(s.steam.ownedGames(ID), SteamProfilePrivateError);
});
