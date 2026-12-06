import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { PlatformBadge } from '../components/PlatformBadge.tsx';
import { RatingInput } from '../components/RatingInput.tsx';
import { locale, msgs, tr } from '../i18n.ts';
import { formatPlaytime, formatRating, genreLabel, modeLabel, platformLabel, platformOf, progressLabel, yearOf } from '../labels.ts';
import { ownershipsInOrder, playtime } from '../libraryView.ts';
import { libraryStore } from '../state.ts';
import { PLATFORMS, PROGRESS, canBePhysical, type Entry, type ListSummary, type Opinion, type PlatformId } from '../types.ts';

const M = msgs(
  {
    hoursPlayed: 'Temps de jeu', hoursUnit: 'h', syncReplaces: 'Remplacé à la prochaine synchro si la plateforme donne le temps.', close: 'Fermer la fiche', playtime: (time: string) => `${time} de jeu`, toBeat: (time: string) => `Environ ${time} pour le finir`,
    theirRating: (name: string) => `La note de ${name}`, myRating: 'Ma note', theirReview: (name: string) => `L’avis de ${name}`, myReview: 'Mon avis',
    noReview: 'Pas d’avis écrit.', reviewPlaceholder: 'Ce que j’en ai pensé',
    platforms: 'Plateformes', physicalLower: 'physique', goneLower: 'ne l’a plus', gone: 'Je ne l’ai plus', physical: 'Physique',
    openIn: (name: string) => `Ouvrir dans ${name}`, open: 'Ouvrir', goneMine: 'je ne l’ai plus',
    edit: 'Modifier', done: 'Fermer', editPlatform: (name: string) => `Modifier ${name}`,
    remove: 'Retirer', removePlatform: (name: string) => `Retirer ${name}`, noPlatform: 'Aucune plateforme.', addPlatform: 'Ajouter une plateforme',
    lists: 'Mes listes', noLists: 'Créer une liste',
    progress: 'Où j’en suis', theirProgress: (name: string) => `Où en est ${name}`,
    played: 'J’y ai joué', others: 'Ce qu’en pensent les autres', summary: 'Résumé',
    confirmRemove: (name: string) => `Retirer « ${name} » de ta bibliothèque ? Sa note et son avis seront perdus.`, removeFromLibrary: 'Retirer de ma bibliothèque',
  },
  {
    hoursPlayed: 'Playtime', hoursUnit: 'h', syncReplaces: 'Replaced at the next sync if the platform reports the time.', close: 'Close the game page', playtime: (time) => `${time} played`, toBeat: (time) => `About ${time} to finish`,
    theirRating: (name) => `${name}’s score`, myRating: 'My score', theirReview: (name) => `${name}’s review`, myReview: 'My review',
    noReview: 'No written review.', reviewPlaceholder: 'What I thought of it',
    platforms: 'Platforms', physicalLower: 'physical', goneLower: 'no longer owns it', gone: 'I no longer own it', physical: 'Physical',
    openIn: (name) => `Open in ${name}`, open: 'Open', goneMine: 'no longer owned',
    edit: 'Edit', done: 'Close', editPlatform: (name) => `Edit ${name}`,
    remove: 'Remove', removePlatform: (name) => `Remove ${name}`, noPlatform: 'No platform.', addPlatform: 'Add a platform',
    lists: 'My lists', noLists: 'Create a list',
    progress: 'Where I’m at', theirProgress: (name) => `Where ${name} is at`,
    played: 'I’ve played it', others: 'What the others think', summary: 'Summary',
    confirmRemove: (name) => `Remove “${name}” from your library? Its score and review will be lost.`, removeFromLibrary: 'Remove from my library',
  },
);

type Props = { entry: Entry; onClose(): void; /** fiche d'un autre membre : rien n'est modifiable */ readOnly?: boolean; ownerName?: string };

export function GameSheet({ entry, onClose, readOnly, ownerName }: Props) {
  const t = tr(M);
  const { game } = entry;
  const [review, setReview] = useState(entry.review ?? '');
  const [opinions, setOpinions] = useState<Opinion[]>([]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PlatformId | null>(null);
  const [lists, setLists] = useState<ListSummary[]>([]);
  useEffect(() => { if (!readOnly) api.lists().then(setLists).catch(() => {}); }, [readOnly]);
  const inList = (l: ListSummary) => l.gameIds.includes(entry.game.id);
  const toggleList = (l: ListSummary) => void (inList(l) ? api.removeFromList(l.id, entry.game.id) : api.addToList(l.id, entry.game.id))
    .then((full) => setLists((all) => all.map((x) => (x.id === l.id ? { ...x, gameIds: full.games.map((g) => g.id), count: full.games.length } : x)))).catch(() => {});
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

  useEffect(() => { setReview(entry.review ?? ''); setAdding(false); setEditing(null); }, [entry.id]);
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
      <button type="button" className="sheet-scrim" aria-label={t.close} onClick={onClose} />
      <aside className="sheet" ref={panel} tabIndex={-1} aria-label={game.name}>
        <button type="button" className="sheet-close" onClick={onClose} aria-label={t.close}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m3 3 10 10M13 3 3 13" /></svg>
        </button>
        <header className="sheet-head">
          <div className="sheet-art"><Cover game={game} eager /></div>
          <div>
            <h2>{game.name}</h2>
            <p className="muted">{[year, ...game.genres.map(genreLabel)].filter(Boolean).join(', ')}</p>
            {game.modes.length > 0 && <p className="muted">{game.modes.map(modeLabel).join(', ')}</p>}
            {game.timeToBeatMinutes ? <p className="muted">{t.toBeat(formatPlaytime(game.timeToBeatMinutes))}</p> : null}
            {minutes > 0 && <p className="muted">{t.playtime(formatPlaytime(minutes))}</p>}
          </div>
        </header>

        <section>
          <h3>{readOnly ? t.theirRating(ownerName ?? '') : t.myRating}</h3>
          <RatingInput value={entry.rating} readOnly={readOnly} onChange={(v) => void update(entry.id, { rating: v })} />
        </section>

        <section>
          <h3>{readOnly ? t.theirReview(ownerName ?? '') : t.myReview}</h3>
          {readOnly ? <p className={entry.review ? 'review' : 'muted'}>{entry.review ?? t.noReview}</p> : (
            <textarea className="textarea" rows={4} placeholder={t.reviewPlaceholder} value={review} onChange={(e) => { setReview(e.target.value); draft.current = { id: entry.id, text: e.target.value }; }} onBlur={flush} maxLength={5000} />
          )}
        </section>

        <section>
          <h3>{t.platforms}</h3>
          <ul className="owns">
            {ownershipsInOrder(entry).map((o) => (
              <li key={o.platform}>
                <PlatformBadge id={o.platform} gone={!o.stillOwned} />
                <span className="muted owns-state">{[o.physical && t.physicalLower, !o.stillOwned && (readOnly ? t.goneLower : t.goneMine)].filter(Boolean).join(', ')}</span>
                {!readOnly && (
                  <>
                    {o.launchUrl && <a className="chip owns-open" href={o.launchUrl} aria-label={t.openIn(o.platform === 'xbox_pc' ? 'Xbox' : platformLabel(o.platform))}>{t.open}</a>}
                    <button type="button" className="link" aria-expanded={editing === o.platform} aria-label={t.editPlatform(platformLabel(o.platform))} onClick={() => setEditing(editing === o.platform ? null : o.platform)}>{editing === o.platform ? t.done : t.edit}</button>
                    {editing === o.platform && (
                      <div className="owns-edit">
                        <label className="check"><input type="checkbox" checked={!o.stillOwned} onChange={(e) => void api.setOwnership(entry.id, o.platform, { stillOwned: !e.target.checked }).then(put)} />{t.gone}</label>
                        {canBePhysical(o.platform) && <label className="check"><input type="checkbox" checked={o.physical} onChange={(e) => void api.setOwnership(entry.id, o.platform, { physical: e.target.checked }).then(put)} />{t.physical}</label>}
                        <PlaytimeField key={o.playtimeMinutes ?? 0} minutes={o.playtimeMinutes} label={t.hoursPlayed} unit={t.hoursUnit} hint={o.source !== 'manual' ? t.syncReplaces : undefined} onChange={(m) => void api.setOwnership(entry.id, o.platform, { playtimeMinutes: m }).then(put)} />
                        <button type="button" className="link danger" onClick={() => void api.removeOwnership(entry.id, o.platform).then(put)} aria-label={t.removePlatform(platformLabel(o.platform))}>{t.remove}</button>
                      </div>
                    )}
                  </>
                )}
              </li>
            ))}
            {!entry.ownerships.length && <li className="muted">{t.noPlatform}</li>}
          </ul>
          {!readOnly && free.length > 0 && (adding ? (
            <div className="chips">
              {free.map((p) => <button key={p.id} type="button" className="chip" onClick={() => void api.setOwnership(entry.id, p.id as PlatformId, {}).then(put).then(() => setAdding(false))}>{platformOf(p.id as PlatformId).short}</button>)}
            </div>
          ) : <button type="button" className="link" onClick={() => setAdding(true)}>{t.addPlatform}</button>)}
        </section>

        {(!readOnly || entry.progress) && (
          <section>
            <h3>{readOnly ? t.theirProgress(ownerName ?? '') : t.progress}</h3>
            {readOnly ? <p>{progressLabel(entry.progress!)}</p> : (
              <div className="chips" role="group" aria-label={t.progress}>
                {PROGRESS.map((p) => <button key={p} type="button" className="chip" aria-pressed={entry.progress === p} onClick={() => void update(entry.id, { progress: entry.progress === p ? null : p, ...(p !== 'backlog' && entry.progress !== p ? { played: true } : {}) })}>{progressLabel(p)}</button>)}
              </div>
            )}
          </section>
        )}

        {!readOnly && (
          <section>
            <label className="check"><input type="checkbox" checked={entry.played} disabled={entry.rating !== null || minutes > 0} onChange={(e) => void update(entry.id, { played: e.target.checked })} />{t.played}</label>
          </section>
        )}

        {!readOnly && (
          <section>
            <h3>{t.lists}</h3>
            <div className="chips" role="group" aria-label={t.lists}>
              {lists.map((l) => <button key={l.id} type="button" className="chip" aria-pressed={inList(l)} onClick={() => toggleList(l)}>{l.name}</button>)}
              <a className="link" href="#/listes">{t.noLists}</a>
            </div>
          </section>
        )}

        {others.length > 0 && (
          <section>
            <h3>{t.others}</h3>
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

        {game.summary && <section><h3>{t.summary}</h3><p className="muted summary" lang="en">{game.summary}</p></section>}

        {!readOnly && (
          <section>
            <button type="button" className="link danger" onClick={() => { if (confirm(t.confirmRemove(game.name))) { void remove(entry.id); onClose(); } }}>{t.removeFromLibrary}</button>
          </section>
        )}
      </aside>
    </div>
  );
}

/** Le temps de jeu d'une plateforme, saisi en heures (12 ou 12,5) et envoyé en minutes quand on quitte le champ. */
function PlaytimeField({ minutes, label, unit, hint, onChange }: { minutes: number | null; label: string; unit: string; hint?: string; onChange: (minutes: number | null) => void }) {
  const shown = minutes ? String(Math.round(minutes / 6) / 10).replace('.', locale().startsWith('fr') ? ',' : '.') : '';
  const [text, setText] = useState(shown);
  const commit = () => {
    const hours = Number(text.trim().replace(',', '.'));
    if (!text.trim()) { if (minutes) onChange(null); return; }
    if (!Number.isFinite(hours) || hours < 0 || hours > 100_000) { setText(shown); return; }
    const next = Math.round(hours * 60);
    if (next !== (minutes ?? 0)) onChange(next || null); else setText(shown);
  };
  return (
    <label className="owns-time">
      <span>{label}</span>
      <input className="field" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      <span className="muted">{unit}</span>
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}
