export type Arc = { index: number; start: number; end: number; d: string };
export type Slice = { label: string; value: number };

const point = (cx: number, cy: number, r: number, deg: number): string => {
  const rad = ((deg - 90) * Math.PI) / 180;
  return `${(cx + r * Math.cos(rad)).toFixed(2)} ${(cy + r * Math.sin(rad)).toFixed(2)}`;
};

/**
 * Parts d'un anneau, en degrés depuis midi dans le sens horaire.
 * `size` est le côté du carré de dessin ; `thickness` l'épaisseur de l'anneau.
 */
export function donutArcs(values: number[], size = 200, thickness = 44): Arc[] {
  const total = values.reduce((n, v) => n + (v > 0 ? v : 0), 0);
  if (!(total > 0)) return [];
  const c = size / 2, R = size / 2, r = R - thickness;
  const arcs: Arc[] = [];
  let at = 0;
  values.forEach((v, index) => {
    if (!(v > 0)) return;
    const start = at, end = at + (v / total) * 360;
    at = end;
    let d: string;
    if (end - start >= 359.999) {
      // anneau complet : un arc SVG de 360° est invisible, on en fait deux demi-tours par bord
      d = `M${point(c, c, R, 0)} A${R} ${R} 0 1 1 ${point(c, c, R, 180)} A${R} ${R} 0 1 1 ${point(c, c, R, 0)} Z M${point(c, c, r, 0)} A${r} ${r} 0 1 0 ${point(c, c, r, 180)} A${r} ${r} 0 1 0 ${point(c, c, r, 0)} Z`;
    } else {
      const large = end - start > 180 ? 1 : 0;
      d = `M${point(c, c, R, start)} A${R} ${R} 0 ${large} 1 ${point(c, c, R, end)} L${point(c, c, r, end)} A${r} ${r} 0 ${large} 0 ${point(c, c, r, start)} Z`;
    }
    arcs.push({ index, start, end, d });
  });
  return arcs;
}

/** Au-delà de `max` parts, les plus petites sont regroupées dans une part « Autres ». */
export function groupOthers(slices: Slice[], max = 8): Slice[] {
  const sorted = [...slices].sort((a, b) => b.value - a.value);
  if (sorted.length <= max) return sorted;
  const kept = sorted.slice(0, max - 1);
  return [...kept, { label: 'Autres', value: sorted.slice(max - 1).reduce((n, s) => n + s.value, 0) }];
}
