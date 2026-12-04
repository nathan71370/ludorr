import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { DEFAULT_FILTERS, type Filters, type Sort } from '../libraryView.ts';
import { go } from '../nav.ts';
import type { Entry, Stats } from '../types.ts';
import { GameSheet } from './GameSheet.tsx';
import { LibraryView } from './Library.tsx';
import { Avatar, countLine, useMembers } from './Members.tsx';
import { StatsView } from './Stats.tsx';

/** La bibliothèque et les stats d'un autre membre. Tout est en lecture seule. */
export function Profile({ userId, gameEntry }: { userId: number; gameEntry?: number }) {
  const members = useMembers();
  const [library, setLibrary] = useState<Entry[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<'games' | 'stats'>('games');
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<Sort>('name');

  useEffect(() => {
    setLibrary(null); setStats(null); setFailed(false); setView('games'); setFilters(DEFAULT_FILTERS);
    let alive = true;
    api.library(userId).then((l) => { if (alive) setLibrary(l); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [userId]);
  useEffect(() => {
    if (view !== 'stats' || stats) return;
    let alive = true;
    api.stats(userId).then((s) => { if (alive) setStats(s); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [view, stats, userId]);

  if (failed || members === 'error') return <div className="empty"><p>Ce profil n’a pas pu être chargé.</p><a className="btn" href="#/membres">Retour aux membres</a></div>;
  if (!members || !library) return <p className="muted" aria-busy="true">Chargement du profil</p>;
  const member = members.find((m) => m.userId === userId);
  if (!member) return <div className="empty"><p>Ce membre n’a pas accès à Ludorr.</p><a className="btn" href="#/membres">Retour aux membres</a></div>;
  const base = `#/membre/${userId}`;
  const open = gameEntry === undefined ? undefined : library.find((e) => e.id === gameEntry);

  return (
    <>
      <div className="profile-head">
        <Avatar m={member} />
        <div>
          <h2>{member.pseudo}</h2>
          <p className="muted">{countLine(member)}</p>
        </div>
        <div className="chips" role="group" aria-label="Ce que tu regardes">
          <button type="button" className="chip" aria-pressed={view === 'games'} onClick={() => setView('games')}>Jeux</button>
          <button type="button" className="chip" aria-pressed={view === 'stats'} onClick={() => setView('stats')}>Stats</button>
        </div>
      </div>
      {view === 'games' ? (
        <LibraryView
          entries={library} filters={filters} sort={sort} onFilters={(p) => setFilters((f) => ({ ...f, ...p }))} onSort={setSort}
          href={(e) => `${base}/jeu/${e.id}`}
          empty={<p>{member.pseudo} n’a encore ajouté aucun jeu.</p>}
        />
      ) : stats ? <StatsView stats={stats} owner={member.pseudo} href={(id) => `${base}/jeu/${id}`} /> : <p className="muted" aria-busy="true">Calcul des stats</p>}
      {open && <GameSheet entry={open} readOnly ownerName={member.pseudo} onClose={() => go(base)} />}
    </>
  );
}
