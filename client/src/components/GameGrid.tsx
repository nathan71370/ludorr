import { msgs, tr } from '../i18n.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatRating } from '../labels.ts';
import type { Entry } from '../types.ts';
import { Cover } from './Cover.tsx';
import { PlatformStack } from './PlatformBadge.tsx';

const GAP = 16;
const CAPTION = 24;

/** Trouve l'ancêtre qui défile (le contenu principal). */
function scroller(el: HTMLElement | null): HTMLElement | Window {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === 'auto' || o === 'scroll') return p;
  }
  return window;
}

/**
 * Grille de jaquettes. Seules les rangées visibles (plus une marge) sont dans la page,
 * pour rester fluide avec des milliers de jeux.
 */
const M = msgs(
  { rated: (r: string) => `Noté ${r} sur 10`, unrated: 'Joué, pas encore noté' },
  { rated: (r) => `Scored ${r} out of 10`, unrated: 'Played, not scored yet' },
);

export function GameGrid({ entries, href }: { entries: Entry[]; href: (e: Entry) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [range, setRange] = useState({ top: 0, height: 800 });

  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = ref.current!;
    const sc = scroller(el);
    const measure = () => {
      const view = sc === window ? { top: 0, height: window.innerHeight } : { top: (sc as HTMLElement).getBoundingClientRect().top, height: (sc as HTMLElement).clientHeight };
      setRange({ top: view.top - el.getBoundingClientRect().top, height: view.height });
    };
    measure();
    sc.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => { sc.removeEventListener('scroll', measure); window.removeEventListener('resize', measure); };
  }, [entries.length, width]);

  const min = width < 520 ? 104 : 150;
  const cols = Math.max(2, Math.floor((width + GAP) / (min + GAP)));
  const cardW = width ? (width - GAP * (cols - 1)) / cols : min;
  const rowH = (cardW * 4) / 3 + CAPTION + GAP;
  const rows = Math.ceil(entries.length / cols);
  const first = Math.max(0, Math.floor(range.top / rowH) - 2);
  const last = Math.min(rows, Math.ceil((range.top + range.height) / rowH) + 2);
  const visible = entries.slice(first * cols, last * cols);

  return (
    <div ref={ref} className="grid" style={{ height: rows * rowH }}>
      {width > 0 && visible.map((e, i) => {
        const index = first * cols + i;
        const gone = !e.ownerships.some((o) => o.stillOwned);
        return (
          <a
            key={e.id}
            href={href(e)}
            className={`card${gone ? ' card-gone' : ''}`}
            style={{ width: cardW, transform: `translate(${(index % cols) * (cardW + GAP)}px, ${Math.floor(index / cols) * rowH}px)` }}
          >
            <span className="card-art">
              <Cover game={e.game} />
              {e.rating !== null && <span className="sticker" aria-label={tr(M).rated(formatRating(e.rating))}>{formatRating(e.rating)}</span>}
              {e.rating === null && e.played && <span className="dot" title={tr(M).unrated} />}
              <PlatformStack entry={e} />
            </span>
            <span className="card-name">{e.game.name}</span>
          </a>
        );
      })}
    </div>
  );
}
