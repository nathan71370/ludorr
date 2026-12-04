import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Bars, Columns, Donut } from '../components/charts/Charts.tsx';
import { Cover } from '../components/Cover.tsx';
import { formatRating, genreLabel, modeLabel, platformOf } from '../labels.ts';
import type { Stats as StatsData } from '../types.ts';

const rating = (v: number) => formatRating(Math.round(v * 10) / 10);

/** `owner` : pseudo du membre regardé ; absent quand ce sont mes propres stats. */
export function StatsView({ stats, href, owner }: { stats: StatsData; href?: (entryId: number) => string; owner?: string }) {
  const t = stats.totals;
  if (!t.games) return <div className="empty"><p>Pas encore de jeux, donc pas encore de stats.</p></div>;
  const years = stats.byReleaseYear;
  const span = years.length ? Array.from({ length: years[years.length - 1].year - years[0].year + 1 }, (_, i) => years[0].year + i) : [];
  const perYear = new Map(years.map((y) => [y.year, y.games]));
  return (
    <div className="stats">
      <dl className="totals">
        <div><dt>Jeux</dt><dd>{t.games}</dd></div>
        <div><dt>Joués</dt><dd>{t.played}</dd></div>
        <div><dt>Jamais joués</dt><dd>{t.neverPlayed}</dd></div>
        <div><dt>Notés</dt><dd>{t.rated}</dd></div>
        <div><dt>Note moyenne</dt><dd>{t.averageRating === null ? '–' : rating(t.averageRating)}</dd></div>
        <div><dt>Heures de jeu</dt><dd>{t.steamHours.toLocaleString('fr-FR')}</dd></div>
      </dl>

      <section className="block">
        <h3>{owner ? `Les genres auxquels joue ${owner}` : 'Les genres auxquels je joue'}</h3>
        <Donut slices={stats.byGenre.map((g) => ({ label: genreLabel(g.genre), value: g.played }))} unit="jeux joués" total={t.played} />
        <p className="muted hint">Un jeu compte dans chacun de ses genres : les parts se recoupent, le total au centre est le nombre de jeux joués.</p>
      </section>

      <section className="block">
        <h3>{owner ? 'Ses genres préférés' : 'Mes genres préférés'}</h3>
        <p className="muted hint">Note moyenne des genres avec au moins 3 jeux notés. Un genre très noté pèse plus qu’un genre noté trois fois.</p>
        <Bars rows={stats.favoriteGenres.slice(0, 10).map((g) => ({ label: genreLabel(g.genre), value: g.averageRating, note: `${g.rated} notés` }))} max={10} format={rating} />
      </section>

      <section className="block">
        <h3>{owner ? 'Ses notes' : 'Mes notes'}</h3>
        <Columns label="Nombre de jeux par note" bins={stats.ratingHistogram.map((b) => ({ label: String(b.rating), value: b.count }))} />
      </section>

      <section className="block">
        <h3>Par plateforme</h3>
        <Bars rows={stats.byPlatform.map((p) => ({ label: platformOf(p.platform).name, value: p.games }))} />
      </section>

      <section className="block">
        <h3>Solo ou à plusieurs</h3>
        <Bars rows={stats.byMode.map((m) => ({ label: modeLabel(m.mode), value: m.games }))} />
      </section>

      <section className="block">
        <h3>Par année de sortie</h3>
        <Columns label="Nombre de jeux par année de sortie" every={span.length > 16 ? 5 : 1} bins={span.map((y) => ({ label: String(y), value: perYear.get(y) ?? 0 }))} />
      </section>

      {stats.top.length > 0 && (
        <section className="block block-wide">
          <h3>{owner ? 'Ses mieux notés' : 'Mes mieux notés'}</h3>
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
  const [stats, setStats] = useState<StatsData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { api.stats().then(setStats).catch(() => setFailed(true)); }, []);
  if (failed) return <div className="empty"><p>Les stats n’ont pas pu être chargées.</p><button type="button" className="btn" onClick={() => location.reload()}>Réessayer</button></div>;
  if (!stats) return <p className="muted" aria-busy="true">Calcul des stats</p>;
  return <StatsView stats={stats} href={(id) => `#/jeu/${id}`} />;
}
