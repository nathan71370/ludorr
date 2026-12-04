import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { authView, inviteFromHash, type AuthInfo, type AuthView } from '../auth.ts';
import { ThemeToggle } from '../components/ThemeToggle.tsx';

const TEXT: Record<AuthView, { title: string; lead: string; action: string; busy: string }> = {
  setup: { title: 'Premier compte', lead: 'Ce Ludorr est tout neuf. Le compte que tu crées maintenant en sera l’admin : c’est lui qui invite les autres.', action: 'Créer mon compte', busy: 'Création du compte' },
  join: { title: 'Rejoindre Ludorr', lead: 'On t’a invité. Choisis le pseudo que les autres verront et un mot de passe.', action: 'Créer mon compte', busy: 'Création du compte' },
  reset: { title: 'Nouveau mot de passe', lead: '', action: 'Enregistrer et me connecter', busy: 'Enregistrement' },
  login: { title: 'Connexion', lead: '', action: 'Me connecter', busy: 'Connexion' },
  deadLink: { title: 'Connexion', lead: '', action: 'Me connecter', busy: 'Connexion' },
};

/** Connexion, premier compte, arrivée par invitation ou nouveau mot de passe : quand Ludorr tient lui-même les comptes. */
export function SignIn() {
  const invite = inviteFromHash(location.hash);
  const [info, setInfo] = useState<AuthInfo | null>(null);
  const [down, setDown] = useState(false);
  const [pseudo, setPseudo] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { api.authState(invite).then(setInfo).catch(() => setDown(true)); }, [invite]);

  if (down) return <div className="empty full"><p>Ludorr ne répond pas.</p><button type="button" className="btn" onClick={() => location.reload()}>Réessayer</button></div>;
  if (!info) return <div className="empty full" aria-busy="true"><p className="muted">Chargement</p></div>;

  const view = authView(info);
  const text = TEXT[view];
  const creating = view === 'setup' || view === 'join';
  const asksPseudo = view !== 'reset';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (view === 'login' || view === 'deadLink') await api.login(pseudo, password);
      else await api.signup({ pseudo: asksPseudo ? pseudo : undefined, password, invite: view === 'setup' ? undefined : invite });
      // Le lien a servi : on repart de la bibliothèque, connecté.
      history.replaceState(null, '', '/#/');
      location.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Ça n’a pas marché. Réessaie.');
      setBusy(false);
    }
  };

  return (
    <div className="signin">
      <ThemeToggle />
      <form className="signin-card stack" onSubmit={(e) => void submit(e)}>
        <p className="wordmark">Ludorr</p>
        <h1>{text.title}</h1>
        {view === 'deadLink' && <p className="note" role="alert">Ce lien a déjà servi ou a expiré. Demande-en un nouveau à la personne qui te l’a envoyé.</p>}
        {text.lead && <p className="muted">{text.lead}</p>}
        {view === 'reset' && <p className="muted">Choisis un nouveau mot de passe pour <b>{info.invite?.pseudo}</b>. Tes autres appareils seront déconnectés.</p>}
        {asksPseudo && (
          <label className="signin-field">Pseudo
            <input className="field" value={pseudo} onChange={(e) => setPseudo(e.target.value)} autoComplete="username" autoCapitalize="none" maxLength={24} required autoFocus />
          </label>
        )}
        <label className="signin-field">Mot de passe
          <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={creating || view === 'reset' ? 'new-password' : 'current-password'} minLength={creating || view === 'reset' ? 8 : undefined} required autoFocus={!asksPseudo} />
        </label>
        {(creating || view === 'reset') && <p className="muted signin-hint">8 caractères au moins.</p>}
        {error && <p className="note" role="alert">{error}</p>}
        <button type="submit" className="btn" disabled={busy}>{busy ? text.busy : text.action}</button>
        {(view === 'login' || view === 'deadLink') && <p className="muted signin-hint">Pas de compte, ou mot de passe oublié ? L’admin de ce Ludorr peut t’envoyer un lien.</p>}
      </form>
    </div>
  );
}
