import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Bars, Columns, Donut } from '../components/charts/Charts.tsx';
import { Cover } from '../components/Cover.tsx';
import { locale, msgs, tr } from '../i18n.ts';
import { formatRating, genreLabel, modeLabel, platformOf, progressLabel } from '../labels.ts';
import type { Stats as StatsData } from '../types.ts';

const M = msgs(
  {
    empty: 'Pas encore de jeux, donc pas encore de stats.',
    games: 'Jeux', played: 'Joués', neverPlayed: 'Jamais joués', rated: 'Notés', average: 'Note moyenne', hours: 'Heures de jeu',
    genresOf: (name: string) => `Les genres auxquels joue ${name}`, myGenres: 'Les genres auxquels je joue', gamesPlayed: 'jeux joués',
    genresHint: 'Un jeu compte dans chacun de ses genres : les parts se recoupent, le total au centre est le nombre de jeux joués.',
    theirFavorites: 'Ses genres préférés', myFavorites: 'Mes genres préférés',
    favoritesHint: 'Note moyenne des genres avec au moins 3 jeux notés. Un genre très noté pèse plus qu’un genre noté trois fois.',
    ratedCount: (n: number) => `${n} notés`, theirRatings: 'Ses notes', myRatings: 'Mes notes', perRating: 'Nombre de jeux par note',
    byPlatform: 'Par plateforme', byProgress: 'Où j’en suis', theirProgress: 'Où il ou elle en est', soloOrMulti: 'Solo ou à plusieurs', byYear: 'Par année de sortie', perYear: 'Nombre de jeux par année de sortie',
    theirTop: 'Ses mieux notés', myTop: 'Mes mieux notés',
    failed: 'Les stats n’ont pas pu être chargées.', retry: 'Réessayer', loading: 'Calcul des stats',
  },
  {
    empty: 'No games yet, so no stats yet.',
    games: 'Games', played: 'Played', neverPlayed: 'Never played', rated: 'Rated', average: 'Average score', hours: 'Hours played',
    genresOf: (name) => `Genres ${name} plays`, myGenres: 'Genres I play', gamesPlayed: 'games played',
    genresHint: 'A game counts in each of its genres: the slices overlap, and the total in the centre is the number of games played.',
    theirFavorites: 'Their favourite genres', myFavorites: 'My favourite genres',
    favoritesHint: 'Average score of genres with at least 3 rated games. A genre rated many times weighs more than one rated three times.',
    ratedCount: (n) => `${n} rated`, theirRatings: 'Their scores', myRatings: 'My scores', perRating: 'Number of games per score',
    byPlatform: 'By platform', byProgress: 'Where I’m at', theirProgress: 'Where they’re at', soloOrMulti: 'Solo or multiplayer', byYear: 'By release year', perYear: 'Number of games per release year',
    theirTop: 'Their top rated', myTop: 'My top rated',
    failed: 'The stats couldn’t be loaded.', retry: 'Try again', loading: 'Working out the stats',
  },
);

const rating = (v: number) => formatRating(Math.round(v * 10) / 10);

/** `owner` : pseudo du membre regardé ; absent quand ce sont mes propres stats. */
export function StatsView({ stats, href, owner }: { stats: StatsData; href?: (entryId: number) => string; owner?: string }) {
  const t = tr(M);
  const totals = stats.totals;
  if (!totals.games) return <div className="empty"><p>{t.empty}</p></div>;
  const years = stats.byReleaseYear;
  const span = years.length ? Array.from({ length: years[years.length - 1].year - years[0].year + 1 }, (_, i) => years[0].year + i) : [];
  const perYear = new Map(years.map((y) => [y.year, y.games]));
  return (
    <div className="stats">
      <dl className="totals">
        <div><dt>{t.games}</dt><dd>{totals.games}</dd></div>
        <div><dt>{t.played}</dt><dd>{totals.played}</dd></div>
        <div><dt>{t.neverPlayed}</dt><dd>{totals.neverPlayed}</dd></div>
        <div><dt>{t.rated}</dt><dd>{totals.rated}</dd></div>
        <div><dt>{t.average}</dt><dd>{totals.averageRating === null ? '–' : rating(totals.averageRating)}</dd></div>
        <div><dt>{t.hours}</dt><dd>{totals.steamHours.toLocaleString(locale())}</dd></div>
      </dl>

      <section className="surface-block">
        <h3>{owner ? t.genresOf(owner) : t.myGenres}</h3>
        <Donut slices={stats.byGenre.map((g) => ({ label: genreLabel(g.genre), value: g.played }))} unit={t.gamesPlayed} total={totals.played} />
        <p className="muted hint">{t.genresHint}</p>
      </section>

      <section className="surface-block">
        <h3>{owner ? t.theirFavorites : t.myFavorites}</h3>
        <p className="muted hint">{t.favoritesHint}</p>
        <Bars rows={stats.favoriteGenres.slice(0, 10).map((g) => ({ label: genreLabel(g.genre), value: g.averageRating, note: t.ratedCount(g.rated) }))} max={10} format={rating} />
      </section>

      <section className="surface-block">
        <h3>{owner ? t.theirRatings : t.myRatings}</h3>
        <Columns label={t.perRating} bins={stats.ratingHistogram.map((b) => ({ label: String(b.rating), value: b.count }))} />
      </section>

      {stats.byProgress.length > 0 && (
        <section className="surface-block">
          <h3>{owner ? t.theirProgress : t.byProgress}</h3>
          <Bars rows={stats.byProgress.map((p) => ({ label: progressLabel(p.progress), value: p.games }))} />
        </section>
      )}

      <section className="surface-block">
        <h3>{t.byPlatform}</h3>
        <Bars rows={stats.byPlatform.map((p) => ({ label: platformOf(p.platform).name, value: p.games }))} />
      </section>

      <section className="surface-block">
        <h3>{t.soloOrMulti}</h3>
        <Bars rows={stats.byMode.map((m) => ({ label: modeLabel(m.mode), value: m.games }))} />
      </section>

      <section className="surface-block">
        <h3>{t.byYear}</h3>
        <Columns label={t.perYear} every={span.length > 16 ? 5 : 1} bins={span.map((y) => ({ label: String(y), value: perYear.get(y) ?? 0 }))} />
      </section>

      {stats.top.length > 0 && (
        <section className="surface-block block-wide">
          <h3>{owner ? t.theirTop : t.myTop}</h3>
          <ol className="top10">
            {stats.top.map((e) => {
              const inner = <><span className="top-art"><Cover game={e.game} /><span className="sticker">{formatRating(e.rating!)}</span></span><span className="card-name">{e.game.name}</span></>;
              return <li key={e.id}>{href ? <a href={href(e.id)}>{inner}</a> : inner}</li>;
            })}
          </ol>
        </section>
      )}
    </div>
  );
}

export function Stats() {
  const t = tr(M);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { api.stats().then(setStats).catch(() => setFailed(true)); }, []);
  if (failed) return <div className="empty"><p>{t.failed}</p><button type="button" className="btn" onClick={() => location.reload()}>{t.retry}</button></div>;
  if (!stats) return <p className="muted" aria-busy="true">{t.loading}</p>;
  return <StatsView stats={stats} href={(id) => `#/jeu/${id}`} />;
}
