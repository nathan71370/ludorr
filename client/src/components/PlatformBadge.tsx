import { msgs, tr } from '../i18n.ts';
import { platformOf } from '../labels.ts';
import { ownershipsInOrder } from '../libraryView.ts';
import type { Entry, PlatformId } from '../types.ts';
import { LOGOS } from './platformLogos.ts';

const M = msgs(
  { gone: (name: string) => `${name} (je ne l’ai plus)`, on: (names: string) => `Sur ${names}` },
  { gone: (name) => `${name} (no longer owned)`, on: (names) => `On ${names}` },
);

/** Le logo seul, dans sa couleur. `size` : hauteur d'un logo carré ; les logos en toutes lettres sont plus bas et plus larges. */
export function PlatformLogo({ id, size = 14 }: { id: PlatformId; size?: number }) {
  const logo = LOGOS[id];
  const ratio = 'src' in logo ? logo.ratio : logo.box[2] / logo.box[3];
  if ('src' in logo) {
    // Logos de console complets : sur plusieurs lignes ils ont besoin de hauteur, en une ligne de longueur.
    const ih = Math.round(size * (ratio > 5 ? 0.6 : ratio > 3 ? 0.8 : ratio > 1.8 ? 1 : 1.15));
    return <img src={logo.src} alt="" width={Math.round(ih * ratio)} height={ih} />;
  }
  const h = ratio > 3 ? size * 0.6 : ratio > 1.3 ? size * 0.8 : size;
  const { path, color, box } = logo;
  return <svg viewBox={box.join(' ')} width={Math.round(h * ratio * 10) / 10} height={h} fill={color} fillRule="evenodd" aria-hidden="true"><path d={path} /></svg>;
}

/**
 * Pastille blanche portant le logo d'une plateforme (les logos sont faits pour un fond clair).
 * `gone` : le membre ne l'a plus dessus. `flat` : sans contour, pour les boutons et les listes.
 */
export function PlatformMark({ id, gone, flat }: { id: PlatformId; gone?: boolean; flat?: boolean }) {
  const p = platformOf(id);
  return (
    <span className={`mark${gone ? ' mark-gone' : ''}${flat ? ' mark-flat' : ''}`} title={gone ? tr(M).gone(p.name) : p.name}>
      <PlatformLogo id={id} size={flat ? 13 : 15} />
      {!flat && LOGOS[id].tag && <b style={{ color: LOGOS[id].color }}>{LOGOS[id].tag}</b>}
    </span>
  );
}
/** Ancien nom, gardé pour les boutons : la pastille sans contour. */
export const PlatformGlyph = ({ id }: { id: PlatformId }) => <PlatformMark id={id} flat />;

/** Les plateformes d'une fiche, posées sur la jaquette : pastilles qui se chevauchent, toujours dans le même ordre. */
export function PlatformStack({ entry, max = 4 }: { entry: Entry; max?: number }) {
  const all = ownershipsInOrder(entry);
  if (!all.length) return null;
  const shown = all.length > max ? all.slice(0, max - 1) : all;
  return (
    <span className="marks" aria-label={tr(M).on(all.map((o) => platformOf(o.platform).name).join(', '))}>
      {shown.map((o) => <PlatformMark key={o.platform} id={o.platform} gone={!o.stillOwned} />)}
      {all.length > shown.length && <span className="mark mark-more"><b>+{all.length - shown.length}</b></span>}
    </span>
  );
}

/** Logo et nom, pour les fiches et les listes. */
export function PlatformBadge({ id, gone }: { id: PlatformId; gone?: boolean }) {
  const p = platformOf(id);
  return (
    <span className={`badge${gone ? ' badge-gone' : ''}`} title={gone ? tr(M).gone(p.name) : p.name}>
      <PlatformMark id={id} gone={gone} flat />
      <span>{p.name}</span>
    </span>
  );
}
