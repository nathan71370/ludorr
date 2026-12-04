import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { PlatformBadge } from '../components/PlatformBadge.tsx';
import { RatingInput } from '../components/RatingInput.tsx';
import { formatPlaytime, formatRating, genreLabel, modeLabel, platformLabel, yearOf } from '../labels.ts';
import { ownershipsInOrder, playtime } from '../libraryView.ts';
import { libraryStore } from '../state.ts';
import { PLATFORMS, type Entry, type Opinion, type PlatformId } from '../types.ts';

type Props = { entry: Entry; onClose(): void; /** fiche d'un autre membre : rien n'est modifiable */ readOnly?: boolean; ownerName?: string };

export function GameSheet({ entry, onClose, readOnly, ownerName }: Props) {
  const { game } = entry;
  const [review, setReview] = useState(entry.review ?? '');
  const [opinions, setOpinions] = useState<Opinion[]>([]);
  const [adding, setAdding] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const { update, put, remove } = libraryStore.getState();
  // Avis en cours de frappe, pas encore enregistré. Fermer la fiche (Échap, retour arrière) ne passe pas par onBlur.
  const draft = useRef<{ id: number; text: string } | null>(null);
  const flush = () => {
    const d = draft.current;
    draft.current = null;
    if (d) void update(d.id, { review: d.text.trim() || null });
  };
  useEffect(() => flush, [entry.id]);

  useEffect(() => { setReview(entry.review ?? ''); setAdding(false); }, [entry.id]);
  useEffect(() => {
    let alive = true;
    setOpinions([]);
    api.opinions(game.id).then((o) => { if (alive) setOpinions(o); }).catch(() => {});
    return () => { alive = false; };
  }, [game.id]);
  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const minutes = playtime(entry);
  const year = yearOf(game.releaseDate);
  const free = PLATFORMS.filter((p) => !entry.ownerships.some((o) => o.platform === p.id));
  const others = readOnly ? opinions.filter((o) => o.pseudo !== ownerName) : opinions;

  return (
    <div className="sheet-wrap">
      <button type="button" className="sheet-scrim" aria-label="Fermer la fiche" onClick={onClose} />
      <aside className="sheet" ref={panel} tabIndex={-1} aria-label={game.name}>
        <button type="button" className="sheet-close" onClick={onClose} aria-label="Fermer la fiche">
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m3 3 10 10M13 3 3 13" /></svg>
        </button>
        <header className="sheet-head">
          <div className="sheet-art"><Cover game={game} eager /></div>
          <div>
            <h2>{game.name}</h2>
            <p className="muted">{[year, ...game.genres.map(genreLabel)].filter(Boolean).join(', ')}</p>
            {game.modes.length > 0 && <p className="muted">{game.modes.map(modeLabel).join(', ')}</p>}
            {minutes > 0 && <p className="muted">{formatPlaytime(minutes)} de jeu</p>}
          </div>
        </header>

        <section>
          <h3>{readOnly ? `La note de ${ownerName}` : 'Ma note'}</h3>
          <RatingInput value={entry.rating} readOnly={readOnly} onChange={(v) => void update(entry.id, { rating: v })} />
        </section>

        <section>
          <h3>{readOnly ? `L’avis de ${ownerName}` : 'Mon avis'}</h3>
          {readOnly ? <p className={entry.review ? 'review' : 'muted'}>{entry.review ?? 'Pas d’avis écrit.'}</p> : (
            <textarea className="textarea" rows={4} placeholder="Ce que j’en ai pensé" value={review} onChange={(e) => { setReview(e.target.value); draft.current = { id: entry.id, text: e.target.value }; }} onBlur={flush} maxLength={5000} />
          )}
        </section>

        <section>
          <h3>Plateformes</h3>
          <ul className="owns">
            {ownershipsInOrder(entry).map((o) => (
              <li key={o.platform}>
                <PlatformBadge id={o.platform} gone={!o.stillOwned} />
                {readOnly ? <span className="muted">{[o.physical && 'physique', !o.stillOwned && 'ne l’a plus'].filter(Boolean).join(', ')}</span> : (
                  <>
                    <label className="check"><input type="checkbox" checked={!o.stillOwned} onChange={(e) => void api.setOwnership(entry.id, o.platform, { stillOwned: !e.target.checked }).then(put)} />Je ne l’ai plus</label>
                    <label className="check"><input type="checkbox" checked={o.physical} onChange={(e) => void api.setOwnership(entry.id, o.platform, { physical: e.target.checked }).then(put)} />Physique</label>
                    <button type="button" className="link" onClick={() => void api.removeOwnership(entry.id, o.platform).then(put)} aria-label={`Retirer ${platformLabel(o.platform)}`}>Retirer</button>
                  </>
                )}
              </li>
            ))}
            {!entry.ownerships.length && <li className="muted">Aucune plateforme.</li>}
          </ul>
          {!readOnly && free.length > 0 && (adding ? (
            <div className="chips">
              {free.map((p) => <button key={p.id} type="button" className="chip" onClick={() => void api.setOwnership(entry.id, p.id as PlatformId, {}).then(put).then(() => setAdding(false))}>{p.short}</button>)}
            </div>
          ) : <button type="button" className="link" onClick={() => setAdding(true)}>Ajouter une plateforme</button>)}
        </section>

        {!readOnly && (
          <section>
            <label className="check"><input type="checkbox" checked={entry.played} disabled={entry.rating !== null || minutes > 0} onChange={(e) => void update(entry.id, { played: e.target.checked })} />J’y ai joué</label>
          </section>
        )}

        {others.length > 0 && (
          <section>
            <h3>Ce qu’en pensent les autres</h3>
            <ul className="opinions">
              {others.map((o) => (
                <li key={o.userId}>
                  <a href={`#/membre/${o.userId}`}>{o.pseudo}</a>
                  {o.rating !== null && <span className="sticker sticker-inline">{formatRating(o.rating)}</span>}
                  {o.review && <p className="review">{o.review}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {game.summary && <section><h3>Résumé</h3><p className="muted summary" lang="en">{game.summary}</p></section>}

        {!readOnly && (
          <section>
            <button type="button" className="link danger" onClick={() => { if (confirm(`Retirer « ${game.name} » de ta bibliothèque ? Sa note et son avis seront perdus.`)) { void remove(entry.id); onClose(); } }}>Retirer de ma bibliothèque</button>
          </section>
        )}
      </aside>
    </div>
  );
}
