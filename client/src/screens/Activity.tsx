import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { msgs, tr } from '../i18n.ts';
import { formatRating } from '../labels.ts';
import { ago } from '../people.ts';
import type { Activity, Progress } from '../types.ts';

// {g} = le jeu, {v} = la note. Le pseudo vient devant.
const M = msgs(
  {
    title: 'Dernières nouvelles',
    added: 'a ajouté {g}', rated: 'a mis {v} à {g}', reviewed: 'a écrit un avis sur {g}', wished: 'veut {g}',
    playing: 'a commencé {g}', finished: 'a terminé {g}', retired: 'a rangé {g}', dropped: 'a abandonné {g}', backlog: 'a mis {g} dans ses jeux à faire',
  },
  {
    title: 'Latest news',
    added: 'added {g}', rated: 'rated {g} {v}/10', reviewed: 'reviewed {g}', wished: 'wants {g}',
    playing: 'started {g}', finished: 'finished {g}', retired: 'retired {g}', dropped: 'dropped {g}', backlog: 'put {g} on their to-play list',
  },
);

function sentence(a: Activity, t: typeof M.fr): string {
  if (a.kind === 'progress') return t[(a.value as Progress) ?? 'playing'] ?? t.playing;
  if (a.kind === 'rated') return t.rated.replace('{v}', formatRating(Number(a.value)));
  return t[a.kind];
}

/** Ce que les autres membres ont fait récemment. Rien à montrer : rien d'affiché. */
export function ActivityFeed() {
  const t = tr(M);
  const [feed, setFeed] = useState<Activity[]>([]);
  useEffect(() => { api.activity().then(setFeed).catch(() => {}); }, []);
  if (!feed.length) return null;
  const now = Date.now();
  return (
    <section className="feed">
      <h2 className="section-title">{t.title}</h2>
      <ul className="rows rows-tight">
        {feed.map((a) => {
          const [before, after] = sentence(a, t).split('{g}');
          return (
            <li key={a.id}>
              <span className="row-art"><Cover game={a.game} /></span>
              <div className="row-text">
                <span><a className="feed-who" href={`#/membre/${a.userId}`}>{a.pseudo}</a> {before}<b>{a.game.name}</b>{after}</span>
                <span className="muted">{ago(a.at, now)}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
