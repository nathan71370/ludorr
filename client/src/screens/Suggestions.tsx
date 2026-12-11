import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { msgs, tr } from '../i18n.ts';
import { formatRating } from '../labels.ts';
import type { Suggestion } from '../types.ts';

const M = msgs(
  { title: 'Les autres te les conseillent', hint: 'Des jeux que tu as, auxquels tu n’as jamais joué, et qu’ils ont notés 8 ou plus.' },
  { title: 'The others recommend these', hint: 'Games you own, have never played, and that they scored 8 or more.' },
);

/** Mes jeux jamais joués que d'autres membres ont aimés. Rien à proposer : rien d'affiché. */
export function Suggestions() {
  const t = tr(M);
  const [list, setList] = useState<Suggestion[]>([]);
  useEffect(() => { api.suggestions().then(setList).catch(() => {}); }, []);
  if (!list.length) return null;
  return (
    <section className="surface-block suggestions">
      <h3>{t.title}</h3>
      <p className="muted hint">{t.hint}</p>
      <ol className="top10">
        {list.map((s) => (
          <li key={s.entry.id}>
            <a href={`#/jeu/${s.entry.id}`}>
              <span className="top-art"><Cover game={s.entry.game} /></span>
              <span className="card-name">{s.entry.game.name}</span>
              <span className="muted fans">{s.fans.map((f) => `${f.pseudo} ${formatRating(f.rating)}`).join(', ')}</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
