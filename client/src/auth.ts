/** Ce que répond `/api/auth/state`. `setup` : aucun compte n'existe encore. */
export type AuthInfo = { mode: 'sso' | 'local' | 'none'; setup?: boolean; invite?: { valid: boolean; pseudo: string | null } };
export type AuthView = 'setup' | 'login' | 'join' | 'reset' | 'deadLink';

export const inviteLink = (origin: string, token: string) => `${origin}/#/rejoindre/${token}`;

export function inviteFromHash(hash: string): string | null {
  const [, a, b] = hash.replace(/^#/, '').split('/');
  return a === 'rejoindre' && b ? b : null;
}

export function authView(info: AuthInfo): AuthView {
  if (info.setup) return 'setup';
  if (!info.invite) return 'login';
  if (!info.invite.valid) return 'deadLink';
  return info.invite.pseudo ? 'reset' : 'join';
}
