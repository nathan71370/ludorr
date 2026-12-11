import { describe, expect, test } from 'vitest';
import { donutArcs, groupOthers } from './components/charts/geometry.ts';

describe('donutArcs', () => {
  test('les angles couvrent le cercle entier, dans l’ordre', () => {
    const arcs = donutArcs([50, 30, 20]);
    expect(arcs).toHaveLength(3);
    expect(arcs[0].start).toBe(0);
    expect(arcs[2].end).toBeCloseTo(360);
    expect(arcs.reduce((n, a) => n + (a.end - a.start), 0)).toBeCloseTo(360);
    expect(arcs[0].end - arcs[0].start).toBeCloseTo(180);
    expect(arcs[1].start).toBeCloseTo(arcs[0].end);
  });
  test('une part de 100 % dessine un anneau complet, pas un arc dégénéré', () => {
    const [arc] = donutArcs([42]);
    expect(arc.d).not.toMatch(/NaN/);
    // un arc SVG de 360° ne se dessine pas : il faut deux demi-arcs par bord
    expect(arc.d.match(/A/g)!.length).toBe(4);
  });
  test('les parts nulles sont ignorées, une liste vide ou nulle ne dessine rien', () => {
    expect(donutArcs([])).toEqual([]);
    expect(donutArcs([0, 0])).toEqual([]);
    const arcs = donutArcs([10, 0, 10]);
    expect(arcs.map((a) => a.index)).toEqual([0, 2]);
  });
  test('aucun tracé ne contient de NaN', () => {
    for (const a of donutArcs([1, 999, 0.001, 5])) expect(a.d).not.toMatch(/NaN/);
  });
});

describe('groupOthers', () => {
  const s = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `G${i}`, value: 100 - i }));
  test('jusqu’à la limite : rien ne change', () => expect(groupOthers(s(8), 8)).toEqual(s(8)));
  test('au-delà : les plus petites parts sont regroupées dans « Autres »', () => {
    const out = groupOthers(s(11), 8);
    expect(out).toHaveLength(8);
    expect(out[7]).toEqual({ label: 'Autres', value: 93 + 92 + 91 + 90 });
    expect(out.reduce((n, x) => n + x.value, 0)).toBe(s(11).reduce((n, x) => n + x.value, 0));
  });
  test('trie par valeur décroissante avant de regrouper', () => {
    expect(groupOthers([{ label: 'a', value: 1 }, { label: 'b', value: 9 }], 8).map((x) => x.label)).toEqual(['b', 'a']);
  });
});

// Un jeu a souvent plusieurs genres : la somme des parts dépasse alors le nombre de jeux.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Donut } from './components/charts/Charts.tsx';
import { setLang } from './i18n.ts';

// These tests read French texts; outside a browser the language defaults to English.
setLang('fr');

test('anneau des genres : le total affiché est le nombre de jeux, pas la somme des genres', () => {
  const html = renderToStaticMarkup(createElement(Donut, { slices: [{ label: 'RPG', value: 3 }, { label: 'Aventure', value: 2 }], unit: 'jeux joués', total: 4 }));
  expect(html).toMatch(/class="donut-num">4</);
  expect(html).toMatch(/<b>3<\/b><small>75\s%<\/small>/);
  expect(html).toMatch(/<b>2<\/b><small>50\s%<\/small>/);
});
