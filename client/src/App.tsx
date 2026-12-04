import { useEffect, useState } from 'react';
import { api, ApiError } from './api.ts';
import { toRate } from './libraryView.ts';
import { go, useRoute, type Route } from './nav.ts';
import { ThemeToggle } from './components/ThemeToggle.tsx';
import { AddGame } from './screens/AddGame.tsx';
import { CommonGames } from './screens/Common.tsx';
import { GameSheet } from './screens/GameSheet.tsx';
import { LibraryView } from './screens/Library.tsx';
import { Members } from './screens/Members.tsx';
import { Pending } from './screens/Pending.tsx';
import { Pick } from './screens/Pick.tsx';
import { Profile } from './screens/Profile.tsx';
import { Settings } from './screens/Settings.tsx';
import { SignIn } from './screens/SignIn.tsx';
import { Stats } from './screens/Stats.tsx';
import { ToRate } from './screens/ToRate.tsx';
import { libraryStore, MeContext, useLibrary } from './state.ts';
import type { Me } from './types.ts';

const ICONS: Record<string, React.ReactNode> = {
  library: <><rect x="2.5" y="3" width="4" height="14" rx="1" /><rect x="8" y="3" width="4" height="14" rx="1" /><path d="m14 5 3.5-1 3 12-3.5 1Z" /></>,
  pick: <><rect x="3" y="3" width="14" height="14" rx="3" /><circle cx="7.5" cy="7.5" r="1" /><circle cx="12.5" cy="12.5" r="1" /><circle cx="12.5" cy="7.5" r="1" /><circle cx="7.5" cy="12.5" r="1" /></>,
  stats: <><path d="M10 2.5a7.5 7.5 0 1 0 7.5 7.5H10Z" /><path d="M13 2.5a5 5 0 0 1 4.5 4.5H13Z" /></>,
  members: <><circle cx="7" cy="7" r="3" /><path d="M1.5 17a5.5 5.5 0 0 1 11 0M13 4.5a3 3 0 0 1 0 5.5M14.5 12.5a5 5 0 0 1 4 4.5" /></>,
  add: <path d="M10 4v12M4 10h12" />,
};
const Icon = ({ name }: { name: string }) => (
  <svg viewBox="0 0 21 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>
);

type Tab = { key: string; label: string; /** libellé de la barre du bas, sur téléphone */ short?: string; href: string; routes: Route['name'][] };
const TABS: Tab[] = [
  { key: 'library', label: 'Bibliothèque', href: '#/', routes: ['library', 'game', 'toRate', 'pending'] },
  { key: 'pick', label: 'À quoi on joue ?', short: 'On joue ?', href: '#/pioche', routes: ['pick'] },
  { key: 'stats', label: 'Stats', href: '#/stats', routes: ['stats'] },
  { key: 'members', label: 'Membres', href: '#/membres', routes: ['members', 'member', 'common'] },
  { key: 'add', label: 'Ajouter un jeu', short: 'Ajouter', href: '#/ajouter', routes: ['add'] },
];

const TITLES: Partial<Record<Route['name'], string>> = { library: 'Ma bibliothèque', game: 'Ma bibliothèque', toRate: 'À noter', pick: 'À quoi on joue ?', stats: 'Mes stats', add: 'Ajouter un jeu', settings: 'Réglages', pending: 'À vérifier', members: 'Membres', member: 'Membres', common: 'Jeux en commun' };

function Screen({ route }: { route: Route }) {
  const { library, filters, sort, setFilters, setSort } = useLibrary((s) => s);
  switch (route.name) {
    case 'toRate': return <ToRate />;
    case 'pick': return <Pick />;
    case 'stats': return <Stats />;
    case 'add': return <AddGame />;
    case 'settings': return <Settings />;
    case 'pending': return <Pending />;
    case 'members': return <Members />;
    case 'common': return <CommonGames ids={route.ids} gameEntry={route.game} />;
    case 'member': return <Profile userId={route.id} gameEntry={route.game} />;
    default:
      return (
        <LibraryView
          entries={library} filters={filters} sort={sort} onFilters={setFilters} onSort={setSort}
          href={(e) => `#/jeu/${e.id}`}
          empty={<><p>Ta bibliothèque est vide.</p><p className="muted">Ajoute un premier jeu, ou relie ton compte Steam dans les réglages.</p></>}
        />
      );
  }
}

export function App() {
  const route = useRoute();
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const { library, loaded, error, clearError } = useLibrary((s) => s);

  useEffect(() => {
    api.me().then(setMe).catch((err) => (err instanceof ApiError && err.status === 401 ? setSignedOut(true) : setFailed(true)));
    void libraryStore.getState().load();
  }, []);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(clearError, 6000);
    return () => clearTimeout(t);
  }, [error, clearError]);

  if (signedOut) return <SignIn />;
  if (failed) return <div className="empty full"><p>Ludorr ne répond pas.</p><button type="button" className="btn" onClick={() => location.reload()}>Réessayer</button></div>;
  if (!me || !loaded) return <div className="empty full" aria-busy="true"><p className="muted">Chargement de ta bibliothèque</p></div>;

  const waiting = toRate(library).length;
  const open = route.name === 'game' ? library.find((e) => e.id === route.id) : undefined;

  return (
    <MeContext.Provider value={me}>
      <div className="shell">
        <nav className="nav" aria-label="Navigation principale">
          <a className="wordmark" href="#/">Ludorr</a>
          <ul>
            {TABS.filter((t) => t.key !== 'members' || me.authMode !== 'none').map((t) => (
              <li key={t.key} className={t.key === 'add' ? 'nav-add' : undefined}><a href={t.href} aria-current={t.routes.includes(route.name) ? 'page' : undefined}><Icon name={t.key} /><span className={t.short ? 'wide' : undefined}>{t.label}</span>{t.short && <span className="narrow" aria-hidden="true">{t.short}</span>}</a></li>
            ))}
          </ul>
          <a className="nav-me" href="#/reglages" aria-current={route.name === 'settings' ? 'page' : undefined} aria-label={`Réglages de ${me.pseudo}`}>
            {me.avatarUrl ? <img src={me.avatarUrl} alt="" /> : <span className="avatar">{me.pseudo.slice(0, 1).toUpperCase()}</span>}
            <span>{me.pseudo}</span>
          </a>
        </nav>
        <main className="main">
          <header className="top">
            <h1>{TITLES[route.name]}</h1>
            {(route.name === 'library' || route.name === 'game') && waiting > 0 && <a className="pill" href="#/a-noter">{waiting} à noter</a>}
            {(route.name === 'toRate' || route.name === 'pending') && <a className="pill" href="#/">Retour à la bibliothèque</a>}
            {route.name === 'members' && <a className="pill" href="#/commun">Jeux en commun</a>}
            {(route.name === 'member' || route.name === 'common') && <a className="pill" href="#/membres">Tous les membres</a>}
            {route.name === 'member' && <a className="pill" href={`#/commun/${route.id}`}>Nos jeux en commun</a>}
            <ThemeToggle />
          </header>
          <Screen route={route} />
        </main>
        {open && <GameSheet entry={open} onClose={() => go('#/')} />}
        {error && <div className="toast" role="alert">{error}</div>}
      </div>
    </MeContext.Provider>
  );
}
