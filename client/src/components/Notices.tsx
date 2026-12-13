import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { msgs, tr, useLang } from '../i18n.ts';
import { ago } from '../people.ts';
import type { Notice } from '../types.ts';

const M = msgs(
  {
    open: 'Notifications', unread: (n: number) => `Notifications, ${n} ${n > 1 ? 'nouvelles' : 'nouvelle'}`, empty: 'Rien de neuf pour l’instant.',
    recap: (year: string) => `Ton bilan ${year} est prêt`, recapHint: 'Tes jeux de l’année, tes meilleures notes, le préféré du groupe.',
    vote: (by: string) => `${by} lance un vote`, voteHint: 'Choisis à quoi on joue.', result: (game: string) => `On joue à ${game}`, resultHint: 'Le vote est clos.',
    release: (game: string) => `${game} est sorti`, releaseHint: 'Il est dans tes envies.',
  },
  {
    open: 'Notifications', unread: (n) => `Notifications, ${n} new`, empty: 'Nothing new for now.',
    recap: (year) => `Your ${year} year in review is ready`, recapHint: 'Your games of the year, your best scores, the group’s favourite.',
    vote: (by) => `${by} started a vote`, voteHint: 'Pick what we play.', result: (game) => `We’re playing ${game}`, resultHint: 'The vote is closed.',
    release: (game) => `${game} is out`, releaseHint: 'It’s on your wishlist.',
  },
);

/** La cloche de l'en-tête : un point quand il y a du nouveau, la liste au clic. Ouvrir la liste vaut lecture. */
export function Notices() {
  useLang();
  const t = tr(M);
  const [items, setItems] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const unread = items.filter((n) => !n.read).length;

  useEffect(() => { api.notices().then(setItems).catch(() => {}); }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', key); };
  }, [open]);

  function toggle() {
    if (open) return close();
    setOpen(true);
    if (unread) void api.readNotices().catch(() => {});
  }
  // Les nouvelles restent marquées tant que la liste est ouverte ; elles sont lues une fois refermée.
  function close() {
    setOpen(false);
    setItems((l) => l.map((n) => ({ ...n, read: true })));
  }

  return (
    <div className="notices" ref={box}>
      <button type="button" className="bell" aria-label={unread ? t.unread(unread) : t.open} title={t.open} aria-expanded={open} onClick={toggle}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9" /><path d="M10 20a2.2 2.2 0 0 0 4 0" />
        </svg>
        {unread > 0 && <span className="bell-dot" />}
      </button>
      {open && (
        <div className="notices-panel" role="dialog" aria-label={t.open}>
          {items.length === 0 && <p className="muted">{t.empty}</p>}
          <ul>
            {items.map((n) => (
              <li key={n.id} data-new={!n.read || undefined}>
                <a href={n.kind === 'recap' ? `#/bilan/${n.value}` : n.kind === 'release' ? '#/envies' : `#/vote/${n.value}`} onClick={close}>
                  <b>{n.kind === 'recap' ? t.recap(n.value) : n.kind === 'vote' ? t.vote(n.data.by ?? '?') : n.kind === 'release' ? t.release(n.data.game ?? '?') : t.result(n.data.game ?? '?')}</b>
                  <span className="muted">{n.kind === 'recap' ? t.recapHint : n.kind === 'vote' ? t.voteHint : n.kind === 'release' ? t.releaseHint : t.resultHint}</span>
                  <span className="muted notices-when">{ago(n.createdAt, Date.now())}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
