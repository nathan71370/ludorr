import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { inviteLink } from '../auth.ts';
import { useMe } from '../state.ts';
import type { MemberSummary } from '../types.ts';

type Link = { url: string; label: string };

/** Un lien fraîchement créé, à copier et à envoyer soi-même. */
function LinkBox({ link }: { link: Link }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [link.url]);
  const copy = () => navigator.clipboard.writeText(link.url).then(() => setCopied(true)).catch(() => {});
  return (
    <>
      <p>{link.label}</p>
      <div className="account-link">
        <input className="field" readOnly value={link.url} aria-label="Lien à envoyer" onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn-quiet" onClick={() => void copy()}>{copied ? 'Copié' : 'Copier'}</button>
      </div>
      <p className="muted">Valable 7 jours, pour une seule utilisation. Envoie-le par le moyen que tu veux.</p>
    </>
  );
}

/** Réglages du compte quand Ludorr tient lui-même les comptes : mot de passe, invitations, déconnexion. */
export function LocalAccount() {
  const me = useMe();
  const [members, setMembers] = useState<MemberSummary[]>([]);
  const [link, setLink] = useState<Link | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  useEffect(() => { if (me.isAdmin) api.members().then(setMembers).catch(() => {}); }, [me.isAdmin]);

  const make = async (label: string, userId?: number) => {
    setInviteError(null);
    try { setLink({ url: inviteLink(location.origin, (await api.createInvite(userId)).token), label }); }
    catch (err) { setInviteError(err instanceof ApiError ? err.message : 'Le lien n’a pas pu être créé. Réessaie.'); }
  };
  const change = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api.changePassword(current, next);
      setCurrent(''); setNext('');
      setMessage({ ok: true, text: 'Mot de passe changé. Tes autres appareils sont déconnectés.' });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : 'Le mot de passe n’a pas pu être changé. Réessaie.' });
    } finally { setBusy(false); }
  };
  const others = members.filter((m) => m.userId !== me.userId);

  return (
    <>
      {me.isAdmin && (
        <section className="block account">
          <h3>Inviter et dépanner</h3>
          <p className="muted">Personne ne peut créer de compte sans ton lien.</p>
          <button type="button" className="btn" onClick={() => void make('Lien d’invitation créé :')}>Créer un lien d’invitation</button>
          {others.length > 0 && (
            <ul className="account-members">
              {others.map((m) => (
                <li key={m.userId}><span>{m.pseudo}</span><button type="button" className="link" onClick={() => void make(`Lien pour que ${m.pseudo} choisisse un nouveau mot de passe :`, m.userId)}>Mot de passe oublié</button></li>
              ))}
            </ul>
          )}
          {inviteError && <p className="note" role="alert">{inviteError}</p>}
          {link && <LinkBox link={link} />}
        </section>
      )}
      <section className="block account">
        <h3>Mon mot de passe</h3>
        <form className="stack account-form" onSubmit={(e) => void change(e)}>
          <input className="field" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Mot de passe actuel" aria-label="Mot de passe actuel" autoComplete="current-password" required />
          <input className="field" type="password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="Nouveau mot de passe (8 caractères au moins)" aria-label="Nouveau mot de passe" autoComplete="new-password" minLength={8} required />
          {message && <p className="note" role={message.ok ? 'status' : 'alert'}>{message.text}</p>}
          <button type="submit" className="btn" disabled={busy}>{busy ? 'Enregistrement' : 'Changer mon mot de passe'}</button>
        </form>
      </section>
      <button type="button" className="btn btn-quiet" onClick={() => void api.logout().finally(() => location.reload())}>Se déconnecter</button>
    </>
  );
}
