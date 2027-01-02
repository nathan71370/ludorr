import { useEffect, useState } from 'react';
import { api, ApiError } from './api.ts';
import { lang as langStore, msgs, tr, useLang } from './i18n.ts';
import { toRate } from './libraryView.ts';
import { go, useRoute, type Route } from './nav.ts';
import { Notices } from './components/Notices.tsx';
import { HomeLink, LangToggle, ThemeToggle } from '@azrodorza/inkrr/react';
import { theme } from './theme.ts';
import { AddGame } from './screens/AddGame.tsx';
import { CommonGames } from './screens/Common.tsx';
import { GameSheet } from './screens/GameSheet.tsx';
import { LibraryView } from './screens/Library.tsx';
import { ListCards, ListPage } from './screens/Lists.tsx';
import { VotePage } from './screens/Vote.tsx';
import { Members } from './screens/Members.tsx';
import { Pending } from './screens/Pending.tsx';
import { Pick } from './screens/Pick.tsx';
import { Profile } from './screens/Profile.tsx';
import { Recap } from './screens/Recap.tsx';
import { Settings } from './screens/Settings.tsx';
import { SignIn } from './screens/SignIn.tsx';
import { Stats } from './screens/Stats.tsx';
import { ToRate } from './screens/ToRate.tsx';
import { Wishes } from './screens/Wishes.tsx';
import { libraryStore, ME_CHANGED, MeContext, useLibrary } from './state.ts';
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

const M = msgs(
  {
    library: 'Bibliothèque', pick: 'À quoi on joue ?', pickShort: 'On joue ?', stats: 'Stats', members: 'Membres', add: 'Ajouter un jeu', addShort: 'Ajouter',
    myLibrary: 'Ma bibliothèque', toRate: 'À noter', myStats: 'Mes stats', settings: 'Réglages', pending: 'À vérifier', common: 'Jeux en commun',
    empty: 'Ta bibliothèque est vide.', emptyHint: 'Ajoute un premier jeu, ou relie ton compte Steam dans les réglages.',
    down: 'Ludorr ne répond pas.', retry: 'Réessayer', loading: 'Chargement de ta bibliothèque', nav: 'Navigation principale',
    settingsOf: (pseudo: string) => `Réglages de ${pseudo}`, waiting: (n: number) => `${n} à noter`, back: 'Retour à la bibliothèque',
    allMembers: 'Tous les membres', ourCommon: 'Nos jeux en commun', wishes: 'Envies', lists: 'Listes', myLists: 'Mes listes', recap: 'Bilan de l’année', vote: 'Vote', recapOf: (year: number) => `Bilan ${year}`, backToStats: 'Retour aux stats',
  },
  {
    library: 'Library', pick: 'What are we playing?', pickShort: 'Play what?', stats: 'Stats', members: 'Members', add: 'Add a game', addShort: 'Add',
    myLibrary: 'My library', toRate: 'To rate', myStats: 'My stats', settings: 'Settings', pending: 'To check', common: 'Games in common',
    empty: 'Your library is empty.', emptyHint: 'Add a first game, or link your Steam account in the settings.',
    down: 'Ludorr is not responding.', retry: 'Try again', loading: 'Loading your library', nav: 'Main navigation',
    settingsOf: (pseudo) => `${pseudo}’s settings`, waiting: (n) => `${n} to rate`, back: 'Back to the library',
    allMembers: 'All members', ourCommon: 'Our games in common', wishes: 'Wishlist', lists: 'Lists', myLists: 'My lists', recap: 'Year in review', vote: 'Vote', recapOf: (year) => `${year} in review`, backToStats: 'Back to the stats',
  },
);
type T = typeof M.fr;

type Tab = { key: string; label: string; /** libellé de la barre du bas, sur téléphone */ short?: string; href: string; routes: Route['name'][] };
const tabs = (t: T): Tab[] => [
  { key: 'library', label: t.library, href: '#/', routes: ['library', 'game', 'toRate', 'pending', 'wishes', 'lists', 'list'] },
  { key: 'pick', label: t.pick, short: t.pickShort, href: '#/pioche', routes: ['pick'] },
  { key: 'stats', label: t.stats, href: '#/stats', routes: ['stats', 'recap'] },
  { key: 'members', label: t.members, href: '#/membres', routes: ['members', 'member', 'common', 'vote'] },
  { key: 'add', label: t.add, short: t.addShort, href: '#/ajouter', routes: ['add'] },
];

const titles = (t: T): Partial<Record<Route['name'], string>> => ({ library: t.myLibrary, game: t.myLibrary, toRate: t.toRate, wishes: t.wishes, lists: t.myLists, list: t.lists, recap: t.recap, vote: t.vote, pick: t.pick, stats: t.myStats, add: t.add, settings: t.settings, pending: t.pending, members: t.members, member: t.members, common: t.common });

function Screen({ route }: { route: Route }) {
  const { library, filters, sort, setFilters, setSort } = useLibrary((s) => s);
  switch (route.name) {
    case 'toRate': return <ToRate />;
    case 'pick': return <Pick />;
    case 'stats': return <Stats />;
    case 'add': return <AddGame />;
    case 'settings': return <Settings />;
    case 'pending': return <Pending />;
    case 'wishes': return <Wishes />;
    case 'lists': return <ListCards />;
    case 'list': return <ListPage id={route.id} />;
    case 'vote': return <VotePage id={route.id} />;
    case 'recap': return <Recap year={route.year} />;
    case 'members': return <Members />;
    case 'common': return <CommonGames ids={route.ids} gameEntry={route.game} />;
    case 'member': return <Profile userId={route.id} gameEntry={route.game} />;
    default:
      return (
        <LibraryView
          entries={library} filters={filters} sort={sort} onFilters={setFilters} onSort={setSort}
          href={(e) => `#/jeu/${e.id}`}
          empty={<><p>{tr(M).empty}</p><p className="muted">{tr(M).emptyHint}</p></>}
        />
      );
  }
}

export function App() {
  const route = useRoute();
  // Lu ici pour que tout l'écran se redessine quand la langue change.
  const lang = useLang();
  const t = tr(M);
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const { library, loaded, error, clearError } = useLibrary((s) => s);

  useEffect(() => {
    api.me().then(setMe).catch((err) => (err instanceof ApiError && err.status === 401 ? setSignedOut(true) : setFailed(true)));
    void libraryStore.getState().load();
    const again = () => { api.me().then(setMe).catch(() => {}); };
    window.addEventListener(ME_CHANGED, again);
    return () => window.removeEventListener(ME_CHANGED, again);
  }, []);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(clearError, 6000);
    return () => clearTimeout(t);
  }, [error, clearError]);

  if (signedOut) return <SignIn key={lang} />;
  if (failed) return <div className="empty full"><p>{t.down}</p><button type="button" className="btn" onClick={() => location.reload()}>{t.retry}</button></div>;
  if (!me || !loaded) return <div className="empty full" aria-busy="true"><p className="muted">{t.loading}</p></div>;

  const waiting = toRate(library).length;
  const open = route.name === 'game' ? library.find((e) => e.id === route.id) : undefined;

  return (
    <MeContext.Provider value={me}>
      <div className="shell" key={lang}>
        <nav className="nav" aria-label={t.nav}>
          <a className="wordmark" href="#/">Ludorr</a>
          <ul>
            {tabs(t).filter((t) => t.key !== 'members' || me.authMode !== 'none').map((t) => (
              <li key={t.key} className={t.key === 'add' ? 'nav-add' : undefined}><a href={t.href} aria-current={t.routes.includes(route.name) ? 'page' : undefined}><Icon name={t.key} /><span className={t.short ? 'wide' : undefined}>{t.label}</span>{t.short && <span className="narrow" aria-hidden="true">{t.short}</span>}</a></li>
            ))}
          </ul>
          <a className="nav-me" href="#/reglages" aria-current={route.name === 'settings' ? 'page' : undefined} aria-label={t.settingsOf(me.pseudo)}>
            {me.avatarUrl ? <img src={me.avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span className="avatar">{me.pseudo.slice(0, 1).toUpperCase()}</span>}
            <span>{me.pseudo}</span>
          </a>
        </nav>
        <main className="main">
          <header className="top">
            <h1>{titles(t)[route.name]}</h1>
            {(route.name === 'library' || route.name === 'game') && waiting > 0 && <a className="pill" href="#/a-noter">{t.waiting(waiting)}</a>}
            {(route.name === 'library' || route.name === 'game') && <a className="pill" href="#/envies">{t.wishes}</a>}
            {(route.name === 'library' || route.name === 'game') && <a className="pill" href="#/listes">{t.lists}</a>}
            {route.name === 'list' && <a className="pill" href="#/listes">{t.myLists}</a>}
            {(route.name === 'toRate' || route.name === 'pending' || route.name === 'wishes' || route.name === 'lists') && <a className="pill" href="#/">{t.back}</a>}
            {route.name === 'stats' && <a className="pill" href="#/bilan">{t.recapOf(new Date().getFullYear())}</a>}
            {route.name === 'recap' && <a className="pill" href="#/stats">{t.backToStats}</a>}
            {route.name === 'members' && <a className="pill" href="#/commun">{t.common}</a>}
            {(route.name === 'member' || route.name === 'common' || route.name === 'vote') && <a className="pill" href="#/membres">{t.allMembers}</a>}
            {route.name === 'member' && <a className="pill" href={`#/commun/${route.id}`}>{t.ourCommon}</a>}
            <div className="top-tools">{me.homeHref && <HomeLink href={me.homeHref} lang={lang} />}<Notices /><LangToggle lang={langStore} /><ThemeToggle theme={theme} lang={langStore.get()} /></div>
          </header>
          <Screen route={route} />
        </main>
        {open && <GameSheet entry={open} onClose={() => go('#/')} />}
        {error && <div className="toast" role="alert">{error}</div>}
      </div>
    </MeContext.Provider>
  );
}
