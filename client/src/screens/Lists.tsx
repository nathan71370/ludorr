import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { msgs, tr } from '../i18n.ts';
import { genreLabel, yearOf } from '../labels.ts';
import { go } from '../nav.ts';
import { move } from '../reorder.ts';
import type { GameList, ListSummary } from '../types.ts';

const M = msgs(
  {
    loading: 'Chargement des listes', failed: 'Les listes n’ont pas pu être chargées.', retry: 'Réessayer',
    empty: 'Aucune liste pour l’instant.', emptyHint: 'Un top 10, les jeux à faire en coop, ceux à finir cet hiver : range tes jeux comme tu veux.',
    theirEmpty: (name: string) => `${name} n’a pas encore de liste.`,
    newName: 'Nom de la liste', namePlaceholder: 'Mon top 10', ranked: 'C’est un classement', create: 'Créer la liste', creating: 'Création…',
    games: (n: number) => (n > 1 ? `${n} jeux` : n === 1 ? '1 jeu' : 'Vide'), rankedTag: 'Classement',
    notFound: 'Cette liste n’existe pas, ou plus.', back: 'Toutes mes listes', by: (name: string) => `Une liste de ${name}`,
    emptyList: 'Cette liste est vide.', emptyListHint: 'Ouvre un jeu de ta bibliothèque et ajoute-le depuis sa fiche.', toLibrary: 'Ouvrir ma bibliothèque',
    rename: 'Renommer', save: 'Enregistrer', cancel: 'Annuler', remove: 'Supprimer la liste', confirmRemove: (name: string) => `Supprimer la liste « ${name} » ?`,
    up: (name: string) => `Monter ${name}`, down: (name: string) => `Descendre ${name}`, takeOut: 'Retirer', takeOutOf: (name: string) => `Retirer ${name} de la liste`,
    dragHint: 'Fais glisser un jeu pour changer l’ordre, ou sers-toi des flèches.',
  },
  {
    loading: 'Loading the lists', failed: 'The lists couldn’t be loaded.', retry: 'Try again',
    empty: 'No lists yet.', emptyHint: 'A top 10, games to play in co-op, the ones to finish this winter: sort your games the way you like.',
    theirEmpty: (name) => `${name} has no lists yet.`,
    newName: 'List name', namePlaceholder: 'My top 10', ranked: 'It’s a ranking', create: 'Create the list', creating: 'Creating…',
    games: (n) => (n > 1 ? `${n} games` : n === 1 ? '1 game' : 'Empty'), rankedTag: 'Ranking',
    notFound: 'This list doesn’t exist, or no longer does.', back: 'All my lists', by: (name) => `A list by ${name}`,
    emptyList: 'This list is empty.', emptyListHint: 'Open a game in your library and add it from its page.', toLibrary: 'Open my library',
    rename: 'Rename', save: 'Save', cancel: 'Cancel', remove: 'Delete the list', confirmRemove: (name) => `Delete the list “${name}”?`,
    up: (name) => `Move ${name} up`, down: (name) => `Move ${name} down`, takeOut: 'Remove', takeOutOf: (name) => `Remove ${name} from the list`,
    dragHint: 'Drag a game to change the order, or use the arrows.',
  },
);

/** Les listes d'un membre en tuiles. `userId` absent : les miennes, avec de quoi en créer une. */
export function ListCards({ userId, ownerName }: { userId?: number; ownerName?: string }) {
  const t = tr(M);
  const [lists, setLists] = useState<ListSummary[] | null | 'error'>(null);
  const [name, setName] = useState('');
  const [ranked, setRanked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setLists(null);
    api.lists(userId).then((l) => { if (alive) setLists(l); }).catch(() => { if (alive) setLists('error'); });
    return () => { alive = false; };
  }, [userId]);
  if (lists === 'error') return <div className="empty"><p>{t.failed}</p><button type="button" className="btn" onClick={() => location.reload()}>{t.retry}</button></div>;
  if (!lists) return <p className="muted" aria-busy="true">{t.loading}</p>;
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const made = await api.createList(name, ranked);
      go(`#/liste/${made.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.failed);
      setBusy(false);
    }
  };
  return (
    <div className="lists">
      {userId === undefined && (
        <form className="list-new" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create(); }}>
          <label className="sr" htmlFor="list-name">{t.newName}</label>
          <input id="list-name" className="field" placeholder={t.namePlaceholder} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <label className="check"><input type="checkbox" checked={ranked} onChange={(e) => setRanked(e.target.checked)} />{t.ranked}</label>
          <button type="submit" className="btn" disabled={busy || !name.trim()}>{busy ? t.creating : t.create}</button>
        </form>
      )}
      {error && <p className="note" role="alert">{error}</p>}
      {!lists.length && (userId === undefined
        ? <div className="empty"><p>{t.empty}</p><p className="muted">{t.emptyHint}</p></div>
        : <div className="empty"><p>{t.theirEmpty(ownerName ?? '')}</p></div>)}
      <ul className="list-cards">
        {lists.map((l) => (
          <li key={l.id}>
            <a href={`#/liste/${l.id}`}>
              <span className="list-covers" data-n={l.covers.length}>{l.covers.map((g, i) => <Cover key={i} game={g} />)}</span>
              <b>{l.name}</b>
              <span className="muted">{[l.ranked && t.rankedTag, t.games(l.count)].filter(Boolean).join(', ')}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ListPage({ id }: { id: number }) {
  const t = tr(M);
  const [list, setList] = useState<GameList | null | 'missing'>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setList(null);
    api.list(id).then((l) => { if (alive) setList(l); }).catch(() => { if (alive) setList('missing'); });
    return () => { alive = false; };
  }, [id]);
  if (list === 'missing') return <div className="empty"><p>{t.notFound}</p><a className="btn" href="#/listes">{t.back}</a></div>;
  if (!list) return <p className="muted" aria-busy="true">{t.loading}</p>;

  const reorder = (from: number, to: number) => {
    const games = move(list.games, from, to);
    if (games === list.games) return;
    setList({ ...list, games });
    void api.patchList(list.id, { order: games.map((g) => g.id) }).then(setList).catch(() => setList(list));
  };
  const drop = () => { if (dragged !== null && over !== null) reorder(dragged, over); setDragged(null); setOver(null); };
  return (
    <div className="list-page">
      <div className="list-head">
        {renaming === null ? <h2>{list.name}</h2> : (
          <form className="list-rename" onSubmit={(e) => { e.preventDefault(); if (renaming.trim()) void api.patchList(list.id, { name: renaming }).then((l) => { setList(l); setRenaming(null); }); }}>
            <input className="field" aria-label={t.newName} value={renaming} maxLength={80} autoFocus onChange={(e) => setRenaming(e.target.value)} />
            <button type="submit" className="btn" disabled={!renaming.trim()}>{t.save}</button>
            <button type="button" className="link" onClick={() => setRenaming(null)}>{t.cancel}</button>
          </form>
        )}
        {list.mine ? renaming === null && (
          <div className="list-tools">
            <label className="check"><input type="checkbox" checked={list.ranked} onChange={(e) => void api.patchList(list.id, { ranked: e.target.checked }).then(setList)} />{t.ranked}</label>
            <button type="button" className="link" onClick={() => setRenaming(list.name)}>{t.rename}</button>
            <button type="button" className="link danger" onClick={() => { if (confirm(t.confirmRemove(list.name))) void api.deleteList(list.id).then(() => go('#/listes')); }}>{t.remove}</button>
          </div>
        ) : <p className="muted">{t.by(list.owner)}</p>}
      </div>
      {!list.games.length && <div className="empty"><p>{t.emptyList}</p>{list.mine && <><p className="muted">{t.emptyListHint}</p><a className="btn" href="#/">{t.toLibrary}</a></>}</div>}
      {list.mine && list.games.length > 1 && <p className="muted hint">{t.dragHint}</p>}
      <ol className={`rows list-games${list.ranked ? ' list-ranked' : ''}`}>
        {list.games.map((g, i) => (
          <li
            key={g.id} draggable={list.mine} data-dragged={dragged === i || undefined} data-over={over === i && dragged !== null && dragged !== i || undefined}
            onDragStart={(e) => { setDragged(i); e.dataTransfer.effectAllowed = 'move'; }}
            onDragOver={(e) => { if (dragged !== null) { e.preventDefault(); setOver(i); } }}
            onDrop={(e) => { e.preventDefault(); drop(); }}
            onDragEnd={() => { setDragged(null); setOver(null); }}
          >
            {list.ranked && <span className="list-rank">{i + 1}</span>}
            <span className="row-art"><Cover game={g} /></span>
            <div className="row-text">
              <b>{g.name}</b>
              <span className="muted">{[yearOf(g.releaseDate), ...g.genres.slice(0, 3).map(genreLabel)].filter(Boolean).join(', ')}</span>
            </div>
            {list.mine && (
              <div className="row-actions">
                <button type="button" className="icon-btn" disabled={i === 0} onClick={() => reorder(i, i - 1)} aria-label={t.up(g.name)}>↑</button>
                <button type="button" className="icon-btn" disabled={i === list.games.length - 1} onClick={() => reorder(i, i + 1)} aria-label={t.down(g.name)}>↓</button>
                <button type="button" className="link" onClick={() => void api.removeFromList(list.id, g.id).then(setList)} aria-label={t.takeOutOf(g.name)}>{t.takeOut}</button>
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
