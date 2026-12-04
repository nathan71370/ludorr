import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { PlatformBadge } from '../components/PlatformBadge.tsx';
import { yearOf } from '../labels.ts';
import { libraryStore } from '../state.ts';
import type { IgdbGame, Pending as PendingItem } from '../types.ts';

/** Les titres importés que la base de jeux n'a pas reconnus avec certitude. */
export function Pending() {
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
      setError(err instanceof ApiError ? err.message : 'L’action a échoué. Réessaie.');
    }
  };
  const search = async () => { setFound(await api.search(q).catch(() => [])); };

  if (!items) return <p className="muted" aria-busy="true">Chargement</p>;
  if (!items.length) return <div className="empty"><p>Rien à vérifier : tous les jeux importés ont été reconnus.</p><a className="btn" href="#/">Voir ma bibliothèque</a></div>;
  return (
    <>
      <p className="count">{items.length} jeux importés n’ont pas été reconnus avec certitude. Choisis le bon, garde-le tel quel ou ignore-le.</p>
      {error && <p className="note" role="alert">{error}</p>}
      <ul className="pending">
        {items.map((p) => {
          const options = searching === p.id && found.length ? found : p.candidates;
          return (
            <li key={p.id} className="block">
              <p className="pending-title"><PlatformBadge id={p.platform} /><b>{p.title}</b></p>
              {options.length > 0 ? (
                <ul className="pending-options">
                  {options.slice(0, 6).map((c) => (
                    <li key={c.igdbId}>
                      <button type="button" onClick={() => void act(p.id, () => api.resolvePending(p.id, c.igdbId))} aria-label={`C’est ${c.name}`}>
                        <Cover game={c} />
                        <span className="card-name">{c.name}</span>
                        <span className="muted">{yearOf(c.releaseDate) ?? ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="muted">Aucune proposition.</p>}
              {searching === p.id ? (
                <form className="filters-row" onSubmit={(e) => { e.preventDefault(); void search(); }}>
                  <input className="field" autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher un autre titre" />
                  <button type="submit" className="btn btn-quiet">Chercher</button>
                </form>
              ) : null}
              <div className="pick-actions">
                {searching !== p.id && <button type="button" className="link" onClick={() => { setSearching(p.id); setQ(p.title); setFound([]); }}>Chercher autre chose</button>}
                <button type="button" className="link" onClick={() => void act(p.id, () => api.keepPending(p.id))}>Garder sous ce nom</button>
                <button type="button" className="link danger" onClick={() => void act(p.id, () => api.ignorePending(p.id))}>Ignorer ce jeu</button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
