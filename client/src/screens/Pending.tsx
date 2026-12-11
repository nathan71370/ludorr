import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { PlatformBadge } from '../components/PlatformBadge.tsx';
import { msgs, tr } from '../i18n.ts';
import { yearOf } from '../labels.ts';
import { libraryStore } from '../state.ts';
import type { IgdbGame, Pending as PendingItem } from '../types.ts';

const M = msgs(
  {
    failed: 'L’action a échoué. Réessaie.', loading: 'Chargement',
    nothing: 'Rien à vérifier : tous les jeux importés ont été reconnus.', seeLibrary: 'Voir ma bibliothèque',
    lead: (count: number) => `${count} jeux importés n’ont pas été reconnus avec certitude. Choisis le bon, garde-le tel quel ou ignore-le.`,
    itIs: (name: string) => `C’est ${name}`, noOptions: 'Aucune proposition.',
    searchLabel: 'Chercher un autre titre', search: 'Chercher', searchOther: 'Chercher autre chose',
    keep: 'Garder sous ce nom', ignore: 'Ignorer ce jeu',
  },
  {
    failed: 'That did not work. Try again.', loading: 'Loading',
    nothing: 'Nothing to check: every imported game was recognised.', seeLibrary: 'See my library',
    lead: (count) => (count === 1
      ? '1 imported game was not recognised with certainty. Pick the right one, keep it as it is or ignore it.'
      : `${count} imported games were not recognised with certainty. For each, pick the right one, keep it as it is or ignore it.`),
    itIs: (name) => `It’s ${name}`, noOptions: 'No suggestions.',
    searchLabel: 'Search for another title', search: 'Search', searchOther: 'Search for something else',
    keep: 'Keep under this name', ignore: 'Ignore this game',
  },
);

/** Les titres importés que la base de jeux n'a pas reconnus avec certitude. */
export function Pending() {
  const t = tr(M);
  const [items, setItems] = useState<PendingItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<IgdbGame[]>([]);
  useEffect(() => { api.pending().then(setItems).catch(() => setItems([])); }, []);

  const done = (id: number) => setItems((l) => l?.filter((p) => p.id !== id) ?? null);
  const act = async (id: number, run: () => Promise<unknown>) => {
    setError(null);
    try {
      const res = await run();
      if (res && typeof res === 'object' && 'game' in res) libraryStore.getState().put(res as never);
      done(id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.failed);
    }
  };
  const search = async () => { setFound(await api.search(q).catch(() => [])); };

  if (!items) return <p className="muted" aria-busy="true">{t.loading}</p>;
  if (!items.length) return <div className="empty"><p>{t.nothing}</p><a className="btn" href="#/">{t.seeLibrary}</a></div>;
  return (
    <>
      <p className="count">{t.lead(items.length)}</p>
      {error && <p className="note" role="alert">{error}</p>}
      <ul className="pending">
        {items.map((p) => {
          const options = searching === p.id && found.length ? found : p.candidates;
          return (
            <li key={p.id} className="surface-block">
              <p className="pending-title"><PlatformBadge id={p.platform} /><b>{p.title}</b></p>
              {options.length > 0 ? (
                <ul className="pending-options">
                  {options.slice(0, 6).map((c) => (
                    <li key={c.igdbId}>
                      <button type="button" onClick={() => void act(p.id, () => api.resolvePending(p.id, c.igdbId))} aria-label={t.itIs(c.name)}>
                        <Cover game={c} />
                        <span className="card-name">{c.name}</span>
                        <span className="muted">{yearOf(c.releaseDate) ?? ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="muted">{t.noOptions}</p>}
              {searching === p.id ? (
                <form className="filters-row" onSubmit={(e) => { e.preventDefault(); void search(); }}>
                  <input className="field" autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label={t.searchLabel} />
                  <button type="submit" className="btn btn-quiet">{t.search}</button>
                </form>
              ) : null}
              <div className="pick-actions">
                {searching !== p.id && <button type="button" className="link" onClick={() => { setSearching(p.id); setQ(p.title); setFound([]); }}>{t.searchOther}</button>}
                <button type="button" className="link" onClick={() => void act(p.id, () => api.keepPending(p.id))}>{t.keep}</button>
                <button type="button" className="link danger" onClick={() => void act(p.id, () => api.ignorePending(p.id))}>{t.ignore}</button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
