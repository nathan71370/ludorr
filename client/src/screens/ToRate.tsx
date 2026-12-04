import { useMemo } from 'react';
import { Cover } from '../components/Cover.tsx';
import { RatingInput } from '../components/RatingInput.tsx';
import { formatPlaytime } from '../labels.ts';
import { playtime, toRate } from '../libraryView.ts';
import { libraryStore, useLibrary } from '../state.ts';

/** Les jeux joués sans note, pour noter à la chaîne. */
export function ToRate() {
  const library = useLibrary((s) => s.library);
  const list = useMemo(() => toRate(library), [library]);
  if (!list.length) return <div className="empty"><p>Tous les jeux auxquels tu as joué ont une note.</p><a className="btn" href="#/">Voir ma bibliothèque</a></div>;
  return (
    <>
      <p className="count">{list.length} jeux joués attendent une note.</p>
      <ul className="rate-list">
        {list.map((e) => (
          <li key={e.id}>
            <a href={`#/jeu/${e.id}`} className="rate-art"><Cover game={e.game} /></a>
            <div>
              <a href={`#/jeu/${e.id}`} className="rate-name">{e.game.name}</a>
              {playtime(e) > 0 && <p className="muted">{formatPlaytime(playtime(e))} de jeu</p>}
              <RatingInput value={e.rating} onChange={(v) => void libraryStore.getState().update(e.id, { rating: v })} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
