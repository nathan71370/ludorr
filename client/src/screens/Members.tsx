import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { ActivityFeed } from './Activity.tsx';
import { VoteBanners } from './Vote.tsx';
import { msgs, tr } from '../i18n.ts';
import { formatRating } from '../labels.ts';
import { useMe } from '../state.ts';
import type { MemberSummary } from '../types.ts';

const M = msgs(
  {
    counts: (games: number, rated: number) => `${games} jeu${games > 1 ? 'x' : ''}, ${rated} noté${rated > 1 ? 's' : ''}`, emptyLibrary: 'Bibliothèque vide',
    membersDown: 'La liste des membres est indisponible pour le moment.', retry: 'Réessayer', loadingMembers: 'Chargement des membres',
    alone: 'Tu es seul ici pour l’instant.', aloneHint: 'Les autres membres apparaîtront dès qu’ils auront ajouté un jeu.',
    average: 'Note moyenne',
  },
  {
    counts: (games, rated) => `${games} game${games === 1 ? '' : 's'}, ${rated} rated`, emptyLibrary: 'Empty library',
    membersDown: 'The member list is unavailable right now.', retry: 'Try again', loadingMembers: 'Loading members',
    alone: 'You’re the only one here for now.', aloneHint: 'Other members will show up as soon as they have added a game.',
    average: 'Average score',
  },
);

export const Avatar = ({ m }: { m: Pick<MemberSummary, 'pseudo' | 'avatarUrl'> }) =>
  m.avatarUrl ? <img className="avatar" src={m.avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span className="avatar">{m.pseudo.slice(0, 1).toUpperCase()}</span>;

export const countLine = (m: MemberSummary) => (m.games ? tr(M).counts(m.games, m.rated) : tr(M).emptyLibrary);

/** Someone with no game and no wish has nothing to show yet: they stay out of the lists until they add one. */
export const hasSomething = (m: MemberSummary) => m.games > 0 || m.wishes > 0;

/** Charge les membres qui ont quelque chose à montrer ; `null` tant que la réponse n'est pas là, `'error'` si elle n'arrive pas. */
export function useMembers(): MemberSummary[] | null | 'error' {
  const [members, setMembers] = useState<MemberSummary[] | null | 'error'>(null);
  useEffect(() => { api.members().then((all) => setMembers(all.filter(hasSomething))).catch(() => setMembers('error')); }, []);
  return members;
}

export function Members() {
  const t = tr(M);
  const me = useMe();
  const members = useMembers();
  if (members === 'error') return <div className="empty"><p>{t.membersDown}</p><button type="button" className="btn" onClick={() => location.reload()}>{t.retry}</button></div>;
  if (!members) return <p className="muted" aria-busy="true">{t.loadingMembers}</p>;
  const others = members.filter((m) => m.userId !== me.userId);
  if (!others.length) return <div className="empty"><p>{t.alone}</p><p className="muted">{t.aloneHint}</p></div>;
  return (
    <>
    <VoteBanners />
    <ul className="members">
      {others.map((m) => (
        <li key={m.userId}>
          <a href={`#/membre/${m.userId}`}>
            <Avatar m={m} />
            <span className="member-name">{m.pseudo}</span>
            <span className="muted">{countLine(m)}</span>
            {m.averageRating !== null && <span className="member-avg"><span className="muted">{t.average}</span><span className="sticker sticker-inline">{formatRating(Math.round(m.averageRating * 10) / 10)}</span></span>}
          </a>
        </li>
      ))}
    </ul>
    <ActivityFeed />
    </>
  );
}
