import type { PlatformId } from './platforms.ts';
import type { Source } from './types.ts';

export type Launchable = { platform: PlatformId; source: Source; externalId: string | null; launchRef: string | null; stillOwned: boolean; physical: boolean };

// Codes des jeux dans l'application Battle.net (ceux de ses raccourcis « battlenet://CODE »).
// Le premier motif qui correspond gagne : les plus précis d'abord.
const BATTLENET: [RegExp, string][] = [
  [/^world of warcraft/, 'WoW'],
  [/^diablo (ii|2)\b.*resurrected/, 'OSI'],
  [/^diablo (iii|3)\b/, 'D3'],
  [/^diablo (iv|4)\b/, 'Fen'],
  [/^diablo immortal/, 'ANBS'],
  [/^hearthstone/, 'WTCG'],
  [/^heroes of the storm/, 'Hero'],
  [/^overwatch/, 'Pro'],
  [/^starcraft (ii|2)\b/, 'S2'],
  [/^starcraft\b/, 'S1'],
  [/^warcraft (iii|3)\b/, 'W3'],
];

const digits = (v: string | null): v is string => !!v && /^\d{1,12}$/.test(v);

/**
 * Le lien qui ouvre ce jeu dans son lanceur sur l'ordinateur, ou null s'il n'y en a pas
 * (console, jeu en boîte, jeu qu'on n'a plus, identifiant inconnu). Rien de ce que renvoie
 * un service n'entre dans le lien sans être vérifié ou encodé.
 */
export function launchUrl(o: Launchable, gameName: string): string | null {
  if (!o.stillOwned || o.physical) return null;
  switch (o.platform) {
    case 'steam':
      if (o.source === 'steam' && digits(o.externalId)) return `steam://nav/games/details/${o.externalId}`;
      return `steam://openurl/https://store.steampowered.com/search/?term=${encodeURIComponent(gameName)}`;
    case 'epic': {
      const parts = (o.launchRef ?? '').split(':');
      if (parts.length !== 3 || parts.some((p) => !p)) return null;
      return `com.epicgames.launcher://apps/${parts.map(encodeURIComponent).join('%3A')}?action=launch&silent=true`;
    }
    case 'xbox_pc':
      if (o.source === 'xbox' && digits(o.externalId)) return `ms-xbl-${Number(o.externalId).toString(16).padStart(8, '0')}://`;
      return null;
    case 'battlenet': {
      const name = gameName.toLowerCase().trim();
      const hit = BATTLENET.find(([re]) => re.test(name));
      return hit ? `battlenet://${hit[1]}` : null;
    }
    default:
      return null;
  }
}
