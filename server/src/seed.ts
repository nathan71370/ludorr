// Données de démonstration : `npm run seed`. Remplit data/ludorr.db pour les membres de dev 1, 2 et 3.
// Les jaquettes « steam:<appid> » viennent du CDN public de Steam ; les autres jeux ont une jaquette générée.
import type { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.ts';
import { upsertGame } from './games.ts';
import { addOwnership, ensureEntry } from './library.ts';
import type { PlatformId } from './platforms.ts';

const G: Record<string, string> = { rpg: 'Role-playing (RPG)', sim: 'Simulator', str: 'Strategy', adv: 'Adventure', ind: 'Indie', sho: 'Shooter', pla: 'Platform', puz: 'Puzzle', rac: 'Racing', spo: 'Sport', fig: 'Fighting', hns: "Hack and slash/Beat 'em up", tbs: 'Turn-based strategy (TBS)', rts: 'Real Time Strategy (RTS)', car: 'Card & Board Game', mus: 'Music', arc: 'Arcade', tac: 'Tactical' };
const M: Record<string, string> = { s: 'Single player', m: 'Multiplayer', c: 'Co-operative', x: 'Split screen', o: 'Massively Multiplayer Online (MMO)', b: 'Battle Royale' };
const T: Record<string, string> = { act: 'Action', fan: 'Fantasy', sf: 'Science fiction', hor: 'Horror', sur: 'Survival', ow: 'Open world', sand: 'Sandbox', ste: 'Stealth', com: 'Comedy', his: 'Historical', bus: 'Business', war: 'Warfare', mys: 'Mystery', par: 'Party' };

// nom | appid Steam (ou -) | année | genres | modes | thèmes | plateforme par défaut
const GAMES = `
Hades|1145360|2020|rpg,hns,ind|s|act,fan|steam
Hades II|1145350|2025|rpg,hns,ind|s|act,fan|steam
Celeste|504230|2018|pla,ind|s|act|steam
Hollow Knight|367520|2017|pla,adv,ind|s|act,fan|steam
Stardew Valley|413150|2016|sim,rpg,ind|s,m,c|fan,bus|steam
Portal 2|620|2011|puz,pla,sho|s,c,x|sf,com|steam
Half-Life 2|220|2004|sho|s|act,sf|steam
The Witcher 3: Wild Hunt|292030|2015|rpg,adv|s|act,fan,ow|steam
Elden Ring|1245620|2022|rpg,adv|s,m,c|act,fan,ow|steam
Cyberpunk 2077|1091500|2020|rpg,sho,adv|s|act,sf,ow|steam
Baldur's Gate 3|1086940|2023|rpg,tbs,adv|s,m,c,x|fan|steam
Factorio|427520|2020|sim,str,ind|s,m,c|sf,sand|steam
RimWorld|294100|2018|sim,str,ind|s|sf,sur|steam
Terraria|105600|2011|pla,adv,ind|s,m,c|act,sand|steam
Cities: Skylines|255710|2015|sim,str|s|bus,sand|steam
Euro Truck Simulator 2|227300|2012|sim,rac|s,m|bus|steam
Civilization VI|289070|2016|str,tbs|s,m|his|steam
Disco Elysium|632470|2019|rpg,adv,ind|s|mys|steam
Outer Wilds|753640|2019|adv,puz,ind|s|sf,mys,ow|steam
Slay the Spire|646570|2019|car,str,ind|s|fan|steam
Dead Cells|588650|2018|pla,hns,ind|s|act|steam
Subnautica|264710|2018|adv,ind|s|sur,sf,ow|steam
Satisfactory|526870|2024|sim,str,ind|s,m,c|sf,sand|steam
Deep Rock Galactic|548430|2020|sho,ind|s,m,c|act,sf|steam
It Takes Two|1426210|2021|pla,adv|m,c,x|act,com|steam
Overcooked! 2|728880|2018|sim,arc,ind|s,m,c,x|com,par|steam
Rocket League|252950|2015|spo,rac|s,m,c,x|act|epic
Among Us|945360|2018|str,ind|m|sf,par|steam
Valheim|892970|2021|adv,rpg,ind|s,m,c|sur,fan,ow|steam
Red Dead Redemption 2|1174180|2019|adv,sho|s,m|act,ow|steam
Grand Theft Auto V|271590|2015|adv,sho,rac|s,m|act,ow|epic
Dark Souls III|374320|2016|rpg,adv|s,m,c|act,fan|steam
Sekiro: Shadows Die Twice|814380|2019|adv,hns|s|act,ste|steam
DOOM Eternal|782330|2020|sho|s,m|act,sf|steam
Microsoft Flight Simulator|1250410|2020|sim|s,m|ow|xbox_pc
Planet Zoo|703080|2019|sim,str|s|bus,sand|steam
Two Point Hospital|535930|2018|sim,str|s|bus,com|steam
Kerbal Space Program|220200|2015|sim,ind|s|sf,sand|steam
Left 4 Dead 2|550|2009|sho|s,m,c,x|act,hor|steam
Counter-Strike 2|730|2023|sho,tac|m|act,war|steam
Risk of Rain 2|632360|2020|sho,ind|s,m,c|act,sf|steam
Vampire Survivors|1794680|2022|rpg,arc,ind|s,c,x|act,hor|steam
Lethal Company|1966720|2023|adv,ind|m,c|hor,sf|steam
Palworld|1623730|2024|adv,rpg,ind|s,m,c|sur,ow|steam
Helldivers 2|553850|2024|sho|m,c|act,sf|steam
Balatro|2379780|2024|car,str,ind|s|com|steam
Cult of the Lamb|1313140|2022|sim,adv,ind|s,c|act,hor|steam
Inscryption|1092790|2021|car,puz,ind|s|hor,mys|steam
Return of the Obra Dinn|653530|2018|puz,adv,ind|s|mys,his|steam
Papers, Please|239030|2013|sim,puz,ind|s|bus|steam
Undertale|391540|2015|rpg,ind|s|fan,com|steam
Cuphead|268910|2017|pla,sho,ind|s,c,x|act|steam
Ori and the Will of the Wisps|1057090|2020|pla,adv|s|fan|xbox_pc
Monster Hunter: World|582010|2018|rpg,hns|s,m,c|act,fan|steam
Persona 5 Royal|1687950|2022|rpg,tbs|s|fan|steam
Divinity: Original Sin 2|435150|2017|rpg,tbs|s,m,c,x|fan|steam
XCOM 2|268500|2016|str,tbs,tac|s,m|sf,war|steam
Frostpunk|323190|2018|sim,str|s|sur|steam
Age of Empires II: Definitive Edition|813780|2019|str,rts|s,m,c|his,war|xbox_pc
Stellaris|281990|2016|str,sim|s,m|sf|steam
Crusader Kings III|1158310|2020|str,sim,rpg|s,m|his|steam
Forza Horizon 5|1551360|2021|rac|s,m,c|ow|xbox_pc
Beat Saber|620980|2019|mus,ind|s,m|act|quest
Half-Life: Alyx|546560|2020|sho,adv,puz|s|act,sf,hor|steam
SUPERHOT VR|617830|2017|sho,ind|s|act|quest
No Man's Sky|275850|2016|adv,sim|s,m,c|sf,sur,ow|steam
Sea of Thieves|1172620|2020|adv|m,c|act,ow|xbox_pc
Phasmophobia|739630|2020|adv,ind|s,m,c|hor|steam
Dave the Diver|1868140|2023|adv,sim,rpg|s|bus|steam
Dredge|1562430|2023|adv,sim,ind|s|hor,mys|epic
Hi-Fi Rush|1817230|2023|hns,mus|s|act,com|xbox_pc
Lies of P|1627720|2023|rpg,adv|s|act,fan|steam
Animal Well|813230|2024|pla,puz,ind|s|mys|steam
Manor Lords|1363080|2024|str,sim,ind|s|his|steam
Farming Simulator 22|1248130|2021|sim|s,m,c|bus|epic
PowerWash Simulator|1290000|2022|sim,ind|s,m,c|bus|steam
House Flipper|613100|2018|sim,ind|s|bus|steam
PC Building Simulator|621060|2019|sim,ind|s|bus|epic
Alan Wake 2|-|2023|adv,sho|s|hor,mys|epic
Fortnite|-|2017|sho|m,c,b|act,sur|epic
Overwatch 2|-|2022|sho|m|act,sf|battlenet
Diablo IV|-|2023|rpg,hns|s,m,c|act,fan,ow|battlenet
World of Warcraft|-|2004|rpg|m,o|fan,ow|battlenet
Hearthstone|-|2014|car,str|s,m|fan|battlenet
The Legend of Zelda: Breath of the Wild|-|2017|adv,rpg|s|act,fan,ow|switch
The Legend of Zelda: Tears of the Kingdom|-|2023|adv,rpg|s|act,fan,ow|switch
Mario Kart 8 Deluxe|-|2017|rac|s,m,x|act,par|switch
Super Mario Odyssey|-|2017|pla,adv|s,c|act|switch
Animal Crossing: New Horizons|-|2020|sim|s,m,c|sand|switch
Super Smash Bros. Ultimate|-|2018|fig,pla|s,m,c|act,par|switch
Mario Kart World|-|2025|rac|s,m,x|act,ow|switch2
God of War Ragnarök|-|2022|adv,hns|s|act,fan|ps5
Marvel's Spider-Man 2|-|2023|adv|s|act,ow|ps5
Astro Bot|-|2024|pla|s|act|ps5
Gran Turismo 7|-|2022|rac,sim|s,m|act|ps5
The Last of Us Part II|-|2020|adv,sho|s|act,hor,sur|ps4
Bloodborne|-|2015|rpg,adv|s,m,c|act,hor|ps4
Uncharted 4: A Thief's End|-|2016|adv,sho|s,m|act|ps4
Grand Theft Auto: Vice City Stories|-|2006|adv,sho,rac|s,m|act,ow|psp
Monster Hunter Freedom Unite|-|2008|rpg,hns|s,m,c|act,fan|psp
LocoRoco|-|2006|pla,puz|s|com|psp_go
Pokémon Platinum|-|2008|rpg,tbs|s,m|fan|dsi
New Super Mario Bros.|-|2006|pla|s,m|act|dsi
Professor Layton and the Curious Village|-|2007|puz,adv|s|mys|dsi
Clash Royale|-|2016|str,car|m|fan|android
Monument Valley|-|2014|puz,ind|s|fan|ios
Pokémon GO|-|2016|rpg,sim|s,m|ow|android
Job Simulator|448280|2016|sim,ind|s|com|quest
Moss|846470|2018|adv,puz,pla|s|fan|quest
`.trim().split('\n');

/** Sagas of the demo games, written by hand the way the game database gives them: series first, then franchise. */
const SAGAS: Record<string, string[]> = {
  'Hades': ['Hades'], 'Hades II': ['Hades'],
  'Portal 2': ['Portal'], 'Half-Life 2': ['Half-Life'], 'Half-Life: Alyx': ['Half-Life'],
  'Elden Ring': ['Souls'], 'Dark Souls III': ['Dark Souls', 'Souls'], 'Bloodborne': ['Souls'], 'Sekiro: Shadows Die Twice': ['Souls'],
  'Grand Theft Auto V': ['Grand Theft Auto'], 'Grand Theft Auto: Vice City Stories': ['Grand Theft Auto'],
  'Monster Hunter: World': ['Monster Hunter'], 'Monster Hunter Freedom Unite': ['Monster Hunter'],
  'The Legend of Zelda: Breath of the Wild': ['The Legend of Zelda'], 'The Legend of Zelda: Tears of the Kingdom': ['The Legend of Zelda'],
  'Mario Kart 8 Deluxe': ['Mario Kart', 'Mario'], 'Mario Kart World': ['Mario Kart', 'Mario'],
  'Super Mario Odyssey': ['Super Mario', 'Mario'], 'New Super Mario Bros.': ['Super Mario', 'Mario'],
  'Pokémon Platinum': ['Pokémon'], 'Pokémon GO': ['Pokémon'],
  'Diablo IV': ['Diablo'], 'World of Warcraft': ['Warcraft'], 'Hearthstone': ['Warcraft'],
};

/** Générateur déterministe : la démo est identique d'une exécution à l'autre. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000);
}

const REVIEWS = ['Un classique, j’y reviens tous les ans.', 'Très bon mais un peu long sur la fin.', 'Pas accroché, abandonné après quelques heures.', 'Parfait à plusieurs.', 'La bande-son est incroyable.', 'Surcoté à mon avis.', 'Le genre de jeu qu’on n’oublie pas.', 'Sympa, sans plus.'];

export function seed(db: DatabaseSync, userIds: number[], now = Date.now()): number {
  const DAY = 86_400_000;
  const ids = GAMES.map((line) => {
    const [name, app, year, genres, modes, themes, platform] = line.split('|');
    const id = upsertGame(db, {
      igdbId: null,
      name,
      coverImageId: app === '-' ? null : `steam:${app}`,
      releaseDate: Date.UTC(Number(year), 5, 15),
      genres: genres.split(',').map((g) => G[g]),
      modes: modes.split(',').map((m) => M[m]),
      themes: themes.split(',').map((t) => T[t]),
      summary: null,
      sagas: SAGAS[name] ?? [],
    }, now);
    return { id, platform: platform as PlatformId, app };
  });
  let created = 0;
  userIds.forEach((userId, u) => {
    const rand = rng(1000 + userId);
    // le premier membre a presque tout, les suivants une partie
    const share = u === 0 ? 0.95 : 0.45;
    for (const g of ids) {
      if (rand() > share) continue;
      const entry = ensureEntry(db, userId, g.id, now - Math.floor(rand() * 900) * DAY);
      if (!entry.created) continue;
      created++;
      const isSteam = g.platform === 'steam';
      const playedIt = rand() < 0.6;
      const minutes = playedIt ? Math.floor(30 + rand() * rand() * 9000) : 0;
      addOwnership(db, entry.id, {
        platform: g.platform,
        source: isSteam ? 'steam' : 'manual',
        externalId: isSteam ? g.app : null,
        stillOwned: g.platform !== 'quest' && g.platform !== 'psp_go' && !(g.platform === 'dsi' && rand() < 0.5),
        physical: ['ps4', 'ps5', 'psp', 'dsi', 'switch'].includes(g.platform) && rand() < 0.6,
        playtimeMinutes: isSteam ? minutes : null,
        lastPlayedAt: isSteam && minutes ? now - Math.floor(rand() * 700) * DAY : null,
      });
      if (isSteam && rand() < 0.08) addOwnership(db, entry.id, { platform: 'switch' });
      if (playedIt && rand() < 0.75) {
        const rating = Math.min(10, Math.max(2, Math.round((6.5 + (rand() + rand() + rand() - 1.5) * 4) * 2) / 2));
        const review = rand() < 0.3 ? REVIEWS[Math.floor(rand() * REVIEWS.length)] : null;
        db.prepare('UPDATE entries SET rating = ?, review = ?, played = 1, rated_at = ? WHERE id = ?').run(rating, review, now - Math.floor(rand() * 400) * DAY, entry.id);
      } else if (playedIt && !isSteam) {
        db.prepare('UPDATE entries SET played = 1 WHERE id = ?').run(entry.id);
      }
    }
  });
  return created;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const dataDir = process.env.DATA_DIR ?? join(here, '..', '..', 'data');
  const db = openDb(join(dataDir, 'ludorr.db'));
  if ((db.prepare('SELECT COUNT(*) AS n FROM games').get() as { n: number }).n > 0) {
    console.log('La base contient déjà des jeux : rien à faire (supprimer data/ pour repartir de zéro).');
    process.exit(0);
  }
  console.log(`${seed(db, [1, 2, 3])} fiches de démonstration créées dans ${dataDir}`);
}
