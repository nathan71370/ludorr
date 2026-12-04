// Ce qu'ont en commun les comptes de console (PlayStation, Nintendo, Xbox, Meta Quest) : on relie le compte une
// fois, Ludorr garde un jeton chiffré, et chaque synchro relit la liste des jeux.
import type { PlatformId } from './types.ts';

/** Le service refuse le jeton ou le code : le membre doit relier son compte de nouveau. */
export class AccountAuthError extends Error { override name = 'AccountAuthError'; }
/** Le service est en panne, injoignable, ou répond autre chose que prévu. */
export class AccountUnavailableError extends Error { override name = 'AccountUnavailableError'; }

/** `played` : le service dit que le membre y a joué (faux pour une simple liste d'achats). */
export type PlayedGame = { externalId: string; title: string; platform: PlatformId; playtimeMinutes: number | null; lastPlayedAt: number | null; played: boolean };
/** `secret` : ce qui permet de revenir lire le compte plus tard ; gardé chiffré. */
export type AccountSession = { accountId: string; label: string; secret: string };

export interface AccountSource {
  /** Page où le membre se connecte, et ce qu'il faut retenir (`state`) jusqu'à son retour. */
  begin?(): { url: string; state: string };
  /** `input` : ce que le membre colle, ou le code rendu par la page de connexion. */
  connect(input: string, state?: string): Promise<AccountSession>;
  /** La connexion ne se fait que par redirection (Xbox) : rien à coller, donc aucune liaison par formulaire. */
  redirectOnly?: boolean;
  /**
   * Les jeux du compte. Le `secret` rendu remplace l'ancien quand le service le renouvelle ; `rotated` est appelé
   * dès le renouvellement, pour que le nouveau jeton soit gardé même si la lecture des jeux échoue ensuite.
   */
  played(secret: string, rotated?: (secret: string) => void): Promise<{ games: PlayedGame[]; secret: string }>;
}

export type Fetch = typeof fetch;

/** Appel réseau commun : une panne ou un délai dépassé devient AccountUnavailableError. */
export function requester(f: Fetch, who: string) {
  return async (url: string, init: RequestInit = {}): Promise<Response> => {
    try {
      return await f(url, { ...init, signal: AbortSignal.timeout(20_000) });
    } catch (err) {
      throw new AccountUnavailableError(`${who} injoignable : ${String(err)}`);
    }
  };
}

/** Le JSON d'une réponse, ou AccountUnavailableError si le service a renvoyé autre chose (page d'erreur, maintenance). */
export async function jsonOf<T>(res: Response, who: string): Promise<T> {
  const j = (await res.json().catch(() => null)) as T | null;
  if (j === null || typeof j !== 'object') throw new AccountUnavailableError(`${who} a répondu autre chose que prévu (${res.status})`);
  return j;
}

export const dateOf = (v: unknown): number | null => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};
