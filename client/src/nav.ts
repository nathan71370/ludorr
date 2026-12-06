import { useSyncExternalStore } from 'react';
import { parseIds } from './common.ts';

export type Route =
  | { name: 'library' } | { name: 'game'; id: number } | { name: 'add' } | { name: 'toRate' } | { name: 'pick' } | { name: 'stats' }
  | { name: 'members' } | { name: 'member'; id: number; game?: number } | { name: 'settings' } | { name: 'pending' } | { name: 'wishes' } | { name: 'recap'; year?: number } | { name: 'lists' } | { name: 'list'; id: number } | { name: 'vote'; id: number }
  /** les jeux que j'ai en commun avec ces membres */
  | { name: 'common'; ids: number[]; game?: number };

export function parse(hash: string): Route {
  const [, a, b, c, d] = hash.replace(/^#/, '').split('/');
  const n = Number(b);
  switch (a) {
    case 'jeu': return Number.isInteger(n) ? { name: 'game', id: n } : { name: 'library' };
    case 'ajouter': return { name: 'add' };
    case 'a-noter': return { name: 'toRate' };
    case 'pioche': return { name: 'pick' };
    case 'stats': return { name: 'stats' };
    case 'membres': return { name: 'members' };
    case 'membre': return Number.isInteger(n) ? { name: 'member', id: n, game: c === 'jeu' && Number.isInteger(Number(d)) ? Number(d) : undefined } : { name: 'members' };
    case 'commun': return { name: 'common', ids: parseIds(b), game: c === 'jeu' && Number.isInteger(Number(d)) ? Number(d) : undefined };
    case 'reglages': return { name: 'settings' };
    case 'a-verifier': return { name: 'pending' };
    case 'listes': return { name: 'lists' };
    case 'liste': return Number.isInteger(n) ? { name: 'list', id: n } : { name: 'lists' };
    case 'vote': return Number.isInteger(n) ? { name: 'vote', id: n } : { name: 'members' };
    case 'envies': return { name: 'wishes' };
    case 'bilan': return { name: 'recap', year: b && Number.isInteger(n) ? n : undefined };
    default: return { name: 'library' };
  }
}

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
let cached = { hash: '', route: { name: 'library' } as Route };
function snapshot(): Route {
  if (cached.hash !== location.hash) cached = { hash: location.hash, route: parse(location.hash) };
  return cached.route;
}
export const useRoute = (): Route => useSyncExternalStore(subscribe, snapshot);
export const go = (hash: string) => { location.hash = hash; };
