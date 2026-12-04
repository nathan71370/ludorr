import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { formatRating } from '../labels.ts';
import { useMe } from '../state.ts';
import type { MemberSummary } from '../types.ts';

export const Avatar = ({ m }: { m: Pick<MemberSummary, 'pseudo' | 'avatarUrl'> }) =>
  m.avatarUrl ? <img className="avatar" src={m.avatarUrl} alt="" /> : <span className="avatar">{m.pseudo.slice(0, 1).toUpperCase()}</span>;

export const countLine = (m: MemberSummary) => (m.games ? `${m.games} jeu${m.games > 1 ? 'x' : ''}, ${m.rated} noté${m.rated > 1 ? 's' : ''}` : 'Bibliothèque vide');

/** Charge les membres de l'app ; `null` tant que la réponse n'est pas là, `'error'` si elle n'arrive pas. */
export function useMembers(): MemberSummary[] | null | 'error' {
  const [members, setMembers] = useState<MemberSummary[] | null | 'error'>(null);
  useEffect(() => { api.members().then(setMembers).catch(() => setMembers('error')); }, []);
  return members;
}

export function Members() {
  const me = useMe();
  const members = useMembers();
  if (members === 'error') return <div className="empty"><p>La liste des membres est indisponible pour le moment.</p><button type="button" className="btn" onClick={() => location.reload()}>Réessayer</button></div>;
  if (!members) return <p className="muted" aria-busy="true">Chargement des membres</p>;
  const others = members.filter((m) => m.userId !== me.userId);
  if (!others.length) return <div className="empty"><p>Tu es seul ici pour l’instant.</p><p className="muted">Les autres membres apparaîtront dès qu’ils auront accès à Ludorr.</p></div>;
  return (
    <ul className="members">
      {others.map((m) => (
        <li key={m.userId}>
          <a href={`#/membre/${m.userId}`}>
            <Avatar m={m} />
            <span className="member-name">{m.pseudo}</span>
            <span className="muted">{countLine(m)}</span>
            {m.averageRating !== null && <span className="member-avg"><span className="muted">Note moyenne</span><span className="sticker sticker-inline">{formatRating(Math.round(m.averageRating * 10) / 10)}</span></span>}
          </a>
        </li>
      ))}
    </ul>
  );
}
