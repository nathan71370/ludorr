import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { commonGames, isMultiplayer } from '../common.ts';
import { Cover } from '../components/Cover.tsx';
import { PlatformStack } from '../components/PlatformBadge.tsx';
import { msgs, tr } from '../i18n.ts';
import { formatRating } from '../labels.ts';
import { go } from '../nav.ts';
import { useLibrary, useMe } from '../state.ts';
import type { Entry } from '../types.ts';
import { GameSheet } from './GameSheet.tsx';
import { Avatar, useMembers } from './Members.tsx';

const M = msgs(
  {
    lastName: (first: string, last: string) => `${first} et ${last}`,
    membersDown: 'La liste des membres est indisponible pour le moment.', retry: 'Réessayer', loadingMembers: 'Chargement des membres',
    alone: 'Tu es seul ici pour l’instant.', aloneHint: 'Les autres membres apparaîtront dès qu’ils auront accès à Ludorr.',
    withWhom: 'Avec qui ?', people: 'Personnes à comparer',
    choose: 'Choisis une ou plusieurs personnes.', chooseHint: 'Tu verras les jeux que vous avez tous dans votre bibliothèque.',
    libraryFailed: 'Une des bibliothèques n’a pas pu être chargée.', comparing: 'Comparaison des bibliothèques',
    none: (names: string) => `Aucun jeu en commun avec ${names}.`, noneHint: 'Retire une personne pour élargir.',
    games: (n: number) => `${n} jeu${n > 1 ? 'x' : ''}`, inCommonWith: (names: string) => `en commun avec ${names}`,
    order: ', du mieux noté par le groupe au moins bien noté', multi: 'Jouables à plusieurs',
    groupAverage: (rating: string) => `Moyenne du groupe : ${rating} sur 10`,
    notRated: (pseudo: string) => `${pseudo} ne l’a pas noté`, ratedBy: (pseudo: string, rating: string) => `${pseudo} : ${rating} sur 10`,
    startVote: 'Lancer un vote', voteFailed: 'Le vote n’a pas pu être lancé.',
    noMulti: 'Aucun de ces jeux ne se joue à plusieurs.', seeAll: 'Voir tous les jeux en commun',
  },
  {
    lastName: (first, last) => `${first} and ${last}`,
    membersDown: 'The member list is unavailable right now.', retry: 'Try again', loadingMembers: 'Loading members',
    alone: 'You’re the only one here for now.', aloneHint: 'Other members will show up as soon as they have access to Ludorr.',
    withWhom: 'With whom?', people: 'People to compare',
    choose: 'Pick one or more people.', chooseHint: 'You’ll see the games you all have in your libraries.',
    libraryFailed: 'One of the libraries couldn’t be loaded.', comparing: 'Comparing libraries',
    none: (names) => `No games in common with ${names}.`, noneHint: 'Remove someone to widen the search.',
    games: (n) => (n === 1 ? '1 game' : `${n} games`), inCommonWith: (names) => `in common with ${names}`,
    order: ', from the group’s highest-rated to its lowest-rated', multi: 'Playable together',
    groupAverage: (rating) => `Group average: ${rating} out of 10`,
    notRated: (pseudo) => `${pseudo} hasn’t rated it`, ratedBy: (pseudo, rating) => `${pseudo}: ${rating} out of 10`,
    startVote: 'Start a vote', voteFailed: 'The vote couldn’t be started.',
    noMulti: 'None of these games can be played together.', seeAll: 'See all games in common',
  },
);

/** « Bob », « Bob et Alice », « Bob, Alice et Zoé ». */
export function listNames(names: string[]): string {
  return names.length < 2 ? names.join('') : tr(M).lastName(names.slice(0, -1).join(', '), names[names.length - 1]);
}

/** Les jeux que j'ai en commun avec les membres choisis. Le choix vit dans l'adresse : on peut revenir en arrière ou la partager. */
export function CommonGames({ ids, gameEntry }: { ids: number[]; gameEntry?: number }) {
  const t = tr(M);
  const me = useMe();
  const members = useMembers();
  const mine = useLibrary((s) => s.library);
  const [libraries, setLibraries] = useState<Record<number, Entry[] | 'error'>>({});
  const [multi, setMulti] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);

  const key = ids.join(',');
  useEffect(() => {
    for (const id of ids) {
      if (libraries[id] !== undefined && libraries[id] !== 'error') continue;
      api.library(id).then((l) => setLibraries((s) => ({ ...s, [id]: l }))).catch(() => setLibraries((s) => ({ ...s, [id]: 'error' })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const others = members && members !== 'error' ? members.filter((m) => m.userId !== me.userId) : [];
  const chosen = others.filter((m) => ids.includes(m.userId));
  const loaded = chosen.every((m) => Array.isArray(libraries[m.userId]));
  const failed = chosen.some((m) => libraries[m.userId] === 'error');
  const all = useMemo(
    () => (loaded && chosen.length ? commonGames(mine, chosen.map((m) => libraries[m.userId] as Entry[])) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mine, libraries, loaded, chosen.map((m) => m.userId).join(',')],
  );
  const shown = multi ? all.filter((c) => isMultiplayer(c.mine.game)) : all;

  if (members === 'error') return <div className="empty"><p>{t.membersDown}</p><button type="button" className="btn" onClick={() => location.reload()}>{t.retry}</button></div>;
  if (!members) return <p className="muted" aria-busy="true">{t.loadingMembers}</p>;
  if (!others.length) return <div className="empty"><p>{t.alone}</p><p className="muted">{t.aloneHint}</p></div>;

  // Un vote déjà en cours : on y retourne au lieu d'en ouvrir un second.
  const startVote = () => {
    setVoteError(null);
    api.startVote(chosen.map((m) => m.userId)).then((v) => go(`#/vote/${v.id}`)).catch(async (err) => {
      if (err instanceof ApiError && err.code === 'vote_en_cours') {
        const mineOpen = (await api.votes().catch(() => [])).find((v) => v.mine && v.open);
        if (mineOpen) return go(`#/vote/${mineOpen.id}`);
      }
      setVoteError(err instanceof ApiError ? err.message : t.voteFailed);
    });
  };
  const base = (list: number[]) => `#/commun${list.length ? `/${list.join(',')}` : ''}`;
  const toggle = (id: number) => go(base(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const here = base(chosen.map((m) => m.userId));
  const open = gameEntry === undefined ? undefined : mine.find((e) => e.id === gameEntry);
  const group = [{ pseudo: me.pseudo, avatarUrl: me.avatarUrl }, ...chosen];
  const withNames = listNames(chosen.map((m) => m.pseudo));

  return (
    <>
      <div className="common-who">
        <span className="muted">{t.withWhom}</span>
        <div className="chips" role="group" aria-label={t.people}>
          {others.map((m) => (
            <button key={m.userId} type="button" className="chip chip-who" aria-pressed={ids.includes(m.userId)} onClick={() => toggle(m.userId)}>
              <Avatar m={m} />{m.pseudo}
            </button>
          ))}
        </div>
      </div>

      {!chosen.length ? (
        <div className="empty"><p>{t.choose}</p><p className="muted">{t.chooseHint}</p></div>
      ) : failed ? (
        <div className="empty"><p>{t.libraryFailed}</p><button type="button" className="btn" onClick={() => location.reload()}>{t.retry}</button></div>
      ) : !loaded ? (
        <p className="muted" aria-busy="true">{t.comparing}</p>
      ) : !all.length ? (
        <div className="empty"><p>{t.none(withNames)}</p>{chosen.length > 1 && <p className="muted">{t.noneHint}</p>}</div>
      ) : (
        <>
          <div className="common-bar">
            <p><strong>{t.games(shown.length)}</strong> {t.inCommonWith(withNames)}<span className="muted">{t.order}</span></p>
            <button type="button" className="chip" aria-pressed={multi} onClick={() => setMulti((v) => !v)}>{t.multi}</button>
            {all.length >= 2 && <button type="button" className="btn" onClick={startVote}>{t.startVote}</button>}
            {voteError && <p className="note" role="alert">{voteError}</p>}
          </div>
          {shown.length ? (
            <ul className="common-grid">
              {shown.map((c) => {
                const e = c.mine;
                return (
                  <li key={e.id}>
                    <a className="common-card" href={`${here}/jeu/${e.id}`}>
                      <span className="card-art">
                        <Cover game={e.game} />
                        {c.average !== null && <span className="sticker" aria-label={t.groupAverage(formatRating(Math.round(c.average * 10) / 10))}>{formatRating(Math.round(c.average * 10) / 10)}</span>}
                        <PlatformStack entry={e} />
                      </span>
                      <span className="card-name">{e.game.name}</span>
                      <span className="common-notes">
                        {group.map((m, i) => (
                          <span key={i} title={c.ratings[i] === null ? t.notRated(m.pseudo) : t.ratedBy(m.pseudo, formatRating(c.ratings[i]!))}>
                            <Avatar m={m} /><b className={c.ratings[i] === null ? 'muted' : undefined}>{c.ratings[i] === null ? '–' : formatRating(c.ratings[i]!)}</b>
                          </span>
                        ))}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="empty"><p>{t.noMulti}</p><button type="button" className="btn" onClick={() => setMulti(false)}>{t.seeAll}</button></div>
          )}
        </>
      )}
      {open && <GameSheet entry={open} onClose={() => go(here)} />}
    </>
  );
}
