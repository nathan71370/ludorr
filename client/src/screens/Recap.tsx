import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Bars } from '../components/charts/Charts.tsx';
import { Cover } from '../components/Cover.tsx';
import { msgs, tr } from '../i18n.ts';
import { formatRating, genreLabel } from '../labels.ts';
import type { Entry, Recap as RecapData } from '../types.ts';

const M = msgs(
  {
    loading: 'Préparation du bilan', failed: 'Le bilan n’a pas pu être chargé.', retry: 'Réessayer', years: 'Année',
    nothing: (year: number) => `Rien de noté ni de terminé en ${year}.`, nothingHint: 'Note un jeu ou passe-le à « Terminé » : il apparaîtra ici.',
    added: 'Jeux ajoutés', rated: 'Jeux notés', finished: 'Jeux terminés', average: 'Note moyenne',
    best: (year: number) => `Mes meilleurs jeux de ${year}`, finishedList: 'Terminés cette année', genres: 'Mes genres de l’année',
    genresHint: 'Parmi les jeux notés ou terminés cette année.',
    group: 'Qui a le plus noté', avgOf: (avg: string) => `moyenne ${avg}`, favorite: 'Le jeu préféré du groupe',
    favoriteLine: (avg: string, n: number) => `${avg} de moyenne, noté par ${n} membres`,
    hours: 'Les heures de jeu par année ne sont pas connues : les plateformes ne donnent qu’un total.',
  },
  {
    loading: 'Preparing the year in review', failed: 'The year in review couldn’t be loaded.', retry: 'Try again', years: 'Year',
    nothing: (year) => `Nothing rated or finished in ${year}.`, nothingHint: 'Score a game or mark it “Finished”: it will show up here.',
    added: 'Games added', rated: 'Games rated', finished: 'Games finished', average: 'Average score',
    best: (year) => `My best games of ${year}`, finishedList: 'Finished this year', genres: 'My genres of the year',
    genresHint: 'Among the games rated or finished this year.',
    group: 'Who rated the most', avgOf: (avg) => `average ${avg}`, favorite: 'The group’s favourite game',
    favoriteLine: (avg, n) => `${avg} on average, rated by ${n} members`,
    hours: 'Hours played per year are not known: the platforms only give a total.',
  },
);

const Shelf = ({ entries, sticker }: { entries: Entry[]; sticker?: boolean }) => (
  <ol className="top10">
    {entries.map((e) => (
      <li key={e.id}>
        <a href={`#/jeu/${e.id}`}>
          <span className="top-art"><Cover game={e.game} />{sticker && e.rating !== null && <span className="sticker">{formatRating(e.rating)}</span>}</span>
          <span className="card-name">{e.game.name}</span>
        </a>
      </li>
    ))}
  </ol>
);

export function Recap({ year }: { year?: number }) {
  const t = tr(M);
  const [recap, setRecap] = useState<RecapData | null | 'error'>(null);
  useEffect(() => {
    let alive = true;
    setRecap(null);
    api.recap(year).then((r) => { if (alive) setRecap(r); }).catch(() => { if (alive) setRecap('error'); });
    return () => { alive = false; };
  }, [year]);
  if (recap === 'error') return <div className="empty"><p>{t.failed}</p><button type="button" className="btn" onClick={() => location.reload()}>{t.retry}</button></div>;
  if (!recap) return <p className="muted" aria-busy="true">{t.loading}</p>;
  const { totals } = recap;
  const empty = !totals.rated && !totals.finished;
  return (
    <div className="recap">
      {recap.years.length > 1 && (
        <div className="chips" role="group" aria-label={t.years}>
          {recap.years.map((y) => <a key={y} className="chip" aria-current={y === recap.year ? 'true' : undefined} href={`#/bilan/${y}`}>{y}</a>)}
        </div>
      )}
      <div className="stats">
        <dl className="totals">
          <div><dt>{t.added}</dt><dd>{totals.added}</dd></div>
          <div><dt>{t.rated}</dt><dd>{totals.rated}</dd></div>
          <div><dt>{t.finished}</dt><dd>{totals.finished}</dd></div>
          <div><dt>{t.average}</dt><dd>{totals.averageRating === null ? '–' : formatRating(totals.averageRating)}</dd></div>
        </dl>
        {empty && <div className="empty block-wide"><p>{t.nothing(recap.year)}</p><p className="muted">{t.nothingHint}</p></div>}
        {recap.best.length > 0 && <section className="surface-block block-wide"><h3>{t.best(recap.year)}</h3><Shelf entries={recap.best} sticker /></section>}
        {recap.finished.length > 0 && <section className="surface-block block-wide"><h3>{t.finishedList}</h3><Shelf entries={recap.finished} /></section>}
        {recap.genres.length > 0 && (
          <section className="surface-block">
            <h3>{t.genres}</h3>
            <p className="muted hint">{t.genresHint}</p>
            <Bars rows={recap.genres.map((g) => ({ label: genreLabel(g.genre), value: g.games }))} />
          </section>
        )}
        {recap.group.length > 0 && (
          <section className="surface-block">
            <h3>{t.group}</h3>
            <Bars rows={recap.group.map((m) => ({ label: m.pseudo, value: m.rated, note: t.avgOf(formatRating(m.averageRating)) }))} />
          </section>
        )}
        {recap.groupFavorite && (
          <section className="surface-block recap-fav">
            <h3>{t.favorite}</h3>
            <div className="recap-fav-row">
              <span className="row-art"><Cover game={recap.groupFavorite.game} /></span>
              <div className="row-text"><b>{recap.groupFavorite.game.name}</b><span className="muted">{t.favoriteLine(formatRating(recap.groupFavorite.averageRating), recap.groupFavorite.raters)}</span></div>
            </div>
          </section>
        )}
      </div>
      <p className="muted hint recap-note">{t.hours}</p>
    </div>
  );
}
