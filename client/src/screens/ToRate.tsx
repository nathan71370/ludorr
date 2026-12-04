import { useMemo } from 'react';
import { Cover } from '../components/Cover.tsx';
import { RatingInput } from '../components/RatingInput.tsx';
import { msgs, tr } from '../i18n.ts';
import { formatPlaytime } from '../labels.ts';
import { playtime, toRate } from '../libraryView.ts';
import { libraryStore, useLibrary } from '../state.ts';

const M = msgs(
  {
    allRated: 'Tous les jeux auxquels tu as joué ont une note.', seeLibrary: 'Voir ma bibliothèque',
    waiting: (n: number) => `${n} jeux joués attendent une note.`, playtime: (time: string) => `${time} de jeu`,
  },
  {
    allRated: 'Every game you’ve played has a score.', seeLibrary: 'See my library',
    waiting: (n) => (n === 1 ? '1 played game is waiting for a score.' : `${n} played games are waiting for a score.`), playtime: (time) => `${time} played`,
  },
);

/** Les jeux joués sans note, pour noter à la chaîne. */
export function ToRate() {
  const t = tr(M);
  const library = useLibrary((s) => s.library);
  const list = useMemo(() => toRate(library), [library]);
  if (!list.length) return <div className="empty"><p>{t.allRated}</p><a className="btn" href="#/">{t.seeLibrary}</a></div>;
  return (
    <>
      <p className="count">{t.waiting(list.length)}</p>
      <ul className="rate-list">
        {list.map((e) => (
          <li key={e.id}>
            <a href={`#/jeu/${e.id}`} className="rate-art"><Cover game={e.game} /></a>
            <div>
              <a href={`#/jeu/${e.id}`} className="rate-name">{e.game.name}</a>
              {playtime(e) > 0 && <p className="muted">{t.playtime(formatPlaytime(playtime(e)))}</p>}
              <RatingInput value={e.rating} onChange={(v) => void libraryStore.getState().update(e.id, { rating: v })} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
