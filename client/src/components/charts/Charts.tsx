import { useState } from 'react';
import { locale, msgs, tr } from '../../i18n.ts';
import { donutArcs, groupOthers, type Slice } from './geometry.ts';

const M = msgs(
  { others: 'Autres', empty: 'Pas encore de données.', breakdown: (parts: string) => `Répartition : ${parts}`, pair: (label: string, value: string) => `${label} : ${value}` },
  { others: 'Others', empty: 'No data yet.', breakdown: (parts) => `Breakdown: ${parts}`, pair: (label, value) => `${label}: ${value}` },
);
/** L'étiquette interne de la part qui regroupe les petites (voir groupOthers). */
const OTHERS = 'Autres';

const pct = (v: number, total: number) => new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: 0 }).format(v / total);

/**
 * Anneau de répartition, avec sa légende chiffrée (jamais la couleur seule).
 * `total` : le vrai nombre d'éléments quand un même élément compte dans plusieurs parts (un jeu a plusieurs genres) ;
 * c'est lui qui s'affiche au centre et qui sert de base aux pourcentages.
 */
export function Donut({ slices, unit, max = 8, total: realTotal }: { slices: Slice[]; unit: string; max?: number; total?: number }) {
  const [hot, setHot] = useState<number | null>(null);
  const t = tr(M);
  const grouped = groupOthers(slices.filter((s) => s.value > 0), max);
  const isOthers = (i: number) => grouped[i].label === OTHERS;
  // La part regroupée porte son nom dans la langue courante.
  const data = grouped.map((s) => (s.label === OTHERS ? { ...s, label: t.others } : s));
  const sum = data.reduce((n, s) => n + s.value, 0);
  const total = realTotal || sum;
  if (!sum) return <p className="muted">{t.empty}</p>;
  const arcs = donutArcs(data.map((s) => s.value));
  const color = (i: number) => (isOthers(i) ? 'var(--series-other)' : `var(--series-${i + 1})`);
  const shown = hot ?? null;
  return (
    <div className="donut">
      <svg viewBox="0 0 200 200" role="img" aria-label={t.breakdown(data.map((s) => `${s.label} ${pct(s.value, total)}`).join(', '))}>
        {arcs.map((a) => (
          <path key={a.index} d={a.d} fill={color(a.index)} stroke="var(--surface)" strokeWidth="2" opacity={hot === null || hot === a.index ? 1 : 0.35}
            onMouseEnter={() => setHot(a.index)} onMouseLeave={() => setHot(null)}>
            <title>{t.pair(data[a.index].label, `${data[a.index].value} ${unit} (${pct(data[a.index].value, total)})`)}</title>
          </path>
        ))}
        <text x="100" y="96" textAnchor="middle" className="donut-num">{shown === null ? total : data[shown].value}</text>
        <text x="100" y="116" textAnchor="middle" className="donut-cap">{shown === null ? unit : data[shown].label}</text>
      </svg>
      <ul className="legend">
        {data.map((s, i) => (
          <li key={s.label} data-hot={hot === i || undefined} onMouseEnter={() => setHot(i)} onMouseLeave={() => setHot(null)}>
            <i style={{ background: color(i) }} />
            <span>{s.label}</span>
            <b>{s.value}</b>
            {/* « Autres » additionne des genres qui se recoupent : son pourcentage ne voudrait rien dire. */}
            {!(realTotal && isOthers(i)) && <small>{pct(s.value, total)}</small>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export type Row = { label: string; value: number; note?: string };

/** Barres horizontales d'une seule teinte : la longueur porte la valeur, l'étiquette la donne. */
export function Bars({ rows, max, format = String }: { rows: Row[]; max?: number; format?: (v: number) => string }) {
  if (!rows.length) return <p className="muted">{tr(M).empty}</p>;
  const top = max ?? Math.max(...rows.map((r) => r.value));
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.label} title={tr(M).pair(r.label, `${format(r.value)}${r.note ? ` (${r.note})` : ''}`)}>
          <span className="bars-label">{r.label}</span>
          <span className="bars-track"><span className="bars-fill" style={{ width: `${top ? (r.value / top) * 100 : 0}%` }} /></span>
          <b>{format(r.value)}</b>
          {r.note && <small>{r.note}</small>}
        </li>
      ))}
    </ul>
  );
}

/** Colonnes pour une série ordonnée (notes de 0 à 10, années). `every` : une étiquette d'axe sur n. */
export function Columns({ bins, every = 1, label }: { bins: { label: string; value: number }[]; every?: number; label: string }) {
  const top = Math.max(1, ...bins.map((b) => b.value));
  if (!bins.some((b) => b.value)) return <p className="muted">{tr(M).empty}</p>;
  return (
    <div className="cols" role="img" aria-label={tr(M).pair(label, bins.filter((b) => b.value).map((b) => tr(M).pair(b.label, String(b.value))).join(', '))}>
      {bins.map((b, i) => (
        <div key={b.label} className="col" title={tr(M).pair(b.label, String(b.value))}>
          <span className="col-value">{b.value > 0 && bins.length <= 14 ? b.value : ''}</span>
          <span className="col-bar" style={{ height: `${(b.value / top) * 100}%` }} />
          <span className="col-label">{i % every === 0 ? b.label : ''}</span>
        </div>
      ))}
    </div>
  );
}
