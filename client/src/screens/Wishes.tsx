import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { PlatformGlyph } from '../components/PlatformBadge.tsx';
import { msgs, tr } from '../i18n.ts';
import { genreLabel, platformOf, yearOf } from '../labels.ts';
import { listNames } from '../people.ts';
import { releaseDay, until, upcomingWishes } from '../releases.ts';
import { libraryStore } from '../state.ts';
import { PLATFORMS, type PlatformId, type Wish } from '../types.ts';

const M = msgs(
  {
    upcoming: 'Sorties à venir', releases: (day: string, when: string) => `Sort le ${day}, ${when}`,
    mine: 'Mes envies', theirs: 'Les envies des autres', loading: 'Chargement des envies', failed: 'Les envies n’ont pas pu être chargées.', retry: 'Réessayer',
    empty: 'Aucune envie pour l’instant.', emptyHint: 'Depuis « Ajouter un jeu », cherche un jeu et choisis « Je le veux ».', addOne: 'Chercher un jeu',
    alsoWant: (names: string) => `${names} le veut aussi`, alsoWantMany: (names: string) => `${names} le veulent aussi`,
    want: (names: string) => `${names} le veut`, wantMany: (names: string) => `${names} le veulent`,
    has: (names: string) => `${names} l’a`, haveMany: (names: string) => `${names} l’ont`, youHave: 'Tu l’as',
    remove: 'Retirer', gotIt: 'Je l’ai maintenant', meToo: 'Je le veux aussi', which: 'Sur quelle plateforme ?', cancel: 'Annuler',
  },
  {
    upcoming: 'Upcoming releases', releases: (day, when) => `Out on ${day}, ${when}`,
    mine: 'My wishlist', theirs: 'What the others want', loading: 'Loading the wishlists', failed: 'The wishlists couldn’t be loaded.', retry: 'Try again',
    empty: 'Nothing on the wishlist yet.', emptyHint: 'From “Add a game”, search for a game and choose “I want it”.', addOne: 'Search for a game',
    alsoWant: (names) => `${names} wants it too`, alsoWantMany: (names) => `${names} want it too`,
    want: (names) => `${names} wants it`, wantMany: (names) => `${names} want it`,
    has: (names) => `${names} owns it`, haveMany: (names) => `${names} own it`, youHave: 'You own it',
    remove: 'Remove', gotIt: 'I have it now', meToo: 'I want it too', which: 'On which platform?', cancel: 'Cancel',
  },
);

export function Wishes() {
  const t = tr(M);
  const [list, setList] = useState<Wish[] | null | 'error'>(null);
  const [buying, setBuying] = useState<number | null>(null);
  const load = () => api.wishes().then(setList).catch(() => setList('error'));
  useEffect(() => { void load(); }, []);

  if (list === 'error') return <div className="empty"><p>{t.failed}</p><button type="button" className="btn" onClick={() => location.reload()}>{t.retry}</button></div>;
  if (!list) return <p className="muted" aria-busy="true">{t.loading}</p>;
  if (!list.length) return <div className="empty"><p>{t.empty}</p><p className="muted">{t.emptyHint}</p><a className="btn" href="#/ajouter">{t.addOne}</a></div>;

  const names = (w: Wish['wantedBy']) => listNames(w.map((u) => u.pseudo));
  const got = async (w: Wish, platform: PlatformId) => {
    libraryStore.getState().put(await api.addEntry(w.game.id, [{ platform }]));
    setBuying(null);
    await load();
  };
  const row = (w: Wish, soon = false) => (
    <li key={w.game.id}>
      <span className="row-art"><Cover game={w.game} /></span>
      <div className="row-text">
        <b>{w.game.name}</b>
        {soon && <span className="row-release">{t.releases(releaseDay(w.game.releaseDate!), until(w.game.releaseDate!, now))}</span>}
        <span className="muted">{[soon ? null : yearOf(w.game.releaseDate), ...w.game.genres.slice(0, 3).map(genreLabel)].filter(Boolean).join(', ')}</span>
        {w.wantedBy.length > 0 && <span>{(w.mine ? (w.wantedBy.length > 1 ? t.alsoWantMany : t.alsoWant) : (w.wantedBy.length > 1 ? t.wantMany : t.want))(names(w.wantedBy))}</span>}
        {w.ownedBy.length > 0 && <span>{(w.ownedBy.length > 1 ? t.haveMany : t.has)(names(w.ownedBy))}</span>}
        {!w.mine && w.iOwn && <span>{t.youHave}</span>}
        {buying === w.game.id && (
          <div className="row-pick">
            <p className="more-title">{t.which}</p>
            <div className="chips">
              {PLATFORMS.map((p) => <button key={p.id} type="button" className="chip chip-plat" onClick={() => void got(w, p.id as PlatformId)}><PlatformGlyph id={p.id as PlatformId} />{platformOf(p.id as PlatformId).short}</button>)}
              <button type="button" className="link" onClick={() => setBuying(null)}>{t.cancel}</button>
            </div>
          </div>
        )}
      </div>
      <div className="row-actions">
        {w.mine ? (
          <>
            <button type="button" className="btn btn-quiet" onClick={() => setBuying(w.game.id)}>{t.gotIt}</button>
            <button type="button" className="link" onClick={() => void api.unwish(w.game.id).then(load)}>{t.remove}</button>
          </>
        ) : !w.iOwn && <button type="button" className="btn btn-quiet" onClick={() => void api.wish(w.game.id).then(load)}>{t.meToo}</button>}
      </div>
    </li>
  );
  // My wishes that are not out yet get their own section, by release date; the others stay below.
  const now = Date.now();
  const upcoming = upcomingWishes(list, now);
  const mine = list.filter((w) => w.mine && !upcoming.includes(w)), theirs = list.filter((w) => !w.mine);
  return (
    <div className="wishes">
      {upcoming.length > 0 && <section><h2 className="section-title">{t.upcoming}</h2><ul className="rows">{upcoming.map((w) => row(w, true))}</ul></section>}
      {mine.length > 0 && <section><h2 className="section-title">{t.mine}</h2><ul className="rows">{mine.map((w) => row(w))}</ul></section>}
      {theirs.length > 0 && <section><h2 className="section-title">{t.theirs}</h2><ul className="rows">{theirs.map((w) => row(w))}</ul></section>}
    </div>
  );
}
