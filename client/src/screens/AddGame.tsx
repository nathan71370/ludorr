import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { PlatformGlyph } from '../components/PlatformBadge.tsx';
import { msgs, tr } from '../i18n.ts';
import { ALL_GENRES, ALL_MODES, genreLabel, modeLabel, yearOf } from '../labels.ts';
import { libraryStore, useLibrary, useMe } from '../state.ts';
import { PLATFORMS, canBePhysical, type IgdbGame, type PlatformId } from '../types.ts';
import { likelyPlatforms } from '../platformPick.ts';

const M = msgs(
  {
    platforms: 'Plateformes', allMachines: 'Toutes les machines',
    failed: 'Le jeu n’a pas pu être ajouté. Réessaie.',
    whichGenre: 'Quel genre de jeu ?', genres: 'Genres', soloOrMulti: 'Solo ou à plusieurs ?', modes: 'Modes de jeu',
    whichPlatform: 'Sur quelle plateforme ?', physical: 'Version physique', gone: 'Je ne l’ai plus', played: 'J’y ai joué', wish: 'Je ne l’ai pas, mais je le veux', wished: (name: string) => `« ${name} » est dans tes envies.`,
    adding: 'Ajout en cours', add: 'Ajouter à ma bibliothèque',
    name: 'Nom du jeu', nameToAdd: 'Nom du jeu à ajouter',
    added: (name: string) => `« ${name} » est dans ta bibliothèque. Tu peux en chercher un autre.`,
    noDatabase: 'La base de jeux n’est pas configurée sur ce serveur : les jeux s’ajoutent par leur nom, sans jaquette. Tu choisis leurs genres toi-même.',
    down: 'La base de jeux ne répond pas. Réessaie dans un instant, ou ajoute le jeu par son nom ci-dessous.',
    searching: 'Recherche',
    alreadyOwned: 'Déjà dans ta bibliothèque : tu peux lui ajouter une plateforme.',
    noResult: (query: string) => `Aucun jeu trouvé pour « ${query} ».`,
    addByHand: (name: string) => `Introuvable ? Ajouter « ${name} » à la main`, addNamed: (name: string) => `Ajouter « ${name} »`,
  },
  {
    platforms: 'Platforms', allMachines: 'All machines',
    failed: 'The game could not be added. Try again.',
    whichGenre: 'What kind of game?', genres: 'Genres', soloOrMulti: 'Solo or with others?', modes: 'Game modes',
    whichPlatform: 'On which platform?', physical: 'Physical copy', gone: 'I no longer own it', played: 'I’ve played it', wish: 'I don’t own it, but I want it', wished: (name) => `“${name}” is on your wishlist.`,
    adding: 'Adding', add: 'Add to my library',
    name: 'Game name', nameToAdd: 'Name of the game to add',
    added: (name) => `“${name}” is in your library. You can search for another one.`,
    noDatabase: 'The game database is not set up on this server: games are added by name, without cover art. You choose their genres yourself.',
    down: 'The game database is not responding. Try again in a moment, or add the game by name below.',
    searching: 'Searching',
    alreadyOwned: 'Already in your library: you can add a platform to it.',
    noResult: (query) => `No game found for “${query}”.`,
    addByHand: (name) => `Can’t find it? Add “${name}” by hand`, addNamed: (name) => `Add “${name}”`,
  },
);

function PlatformPicker({ hints, chosen, onToggle }: { hints: PlatformId[]; chosen: PlatformId[]; onToggle(p: PlatformId): void }) {
  // les plateformes où le jeu est sorti d'abord (voir likelyPlatforms) ; les autres restent à un clic
  // Sans indication (jeu ajouté à la main), tout est montré d'emblée.
  const t = tr(M);
  const [all, setAll] = useState(false);
  const likely = likelyPlatforms(hints, chosen);
  const shown = all || !likely.length ? PLATFORMS : PLATFORMS.filter((p) => likely.includes(p.id as PlatformId));
  return (
    <div className="chips" role="group" aria-label={t.platforms}>
      {shown.map((p) => (
        <button key={p.id} type="button" className="chip chip-plat" aria-pressed={chosen.includes(p.id as PlatformId)} onClick={() => onToggle(p.id as PlatformId)}><PlatformGlyph id={p.id as PlatformId} />{p.short}</button>
      ))}
      {shown.length < PLATFORMS.length && <button type="button" className="link" onClick={() => setAll(true)}>{t.allMachines}</button>}
    </div>
  );
}

export function AddGame() {
  const t = tr(M);
  const me = useMe();
  const library = useLibrary((s) => s.library);
  const owned = useMemo(() => new Set(library.map((e) => e.game.igdbId)), [library]);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<IgdbGame[] | null>(null);
  const [state, setState] = useState<'idle' | 'searching' | 'down'>('idle');
  const [open, setOpen] = useState<number | 'custom' | null>(null);
  const [chosen, setChosen] = useState<PlatformId[]>([]);
  const [gone, setGone] = useState(false);
  const [physical, setPhysical] = useState(false);
  const [played, setPlayed] = useState(false);
  // jeu ajouté à la main : genres et modes choisis par le membre, pour qu'il compte dans les filtres, les stats et la pioche
  const [genres, setGenres] = useState<string[]>([]);
  const [modes, setModes] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me.features.igdb) return;
    const text = q.trim();
    if (text.length < 2) { setResults(null); setState('idle'); return; }
    let alive = true;
    setState('searching');
    const timer = setTimeout(() => {
      api.search(text).then((r) => { if (alive) { setResults(r); setState('idle'); } }).catch(() => { if (alive) setState('down'); });
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [q, me.features.igdb]);

  const pick = (id: number | 'custom') => { setOpen(open === id ? null : id); setChosen([]); setGone(false); setPhysical(false); setPlayed(false); setGenres([]); setModes([]); setError(null); };
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const toggle = (p: PlatformId) => setChosen(chosen.includes(p) ? chosen.filter((x) => x !== p) : [...chosen, p]);
  const save = async (name: string, getGameId: () => Promise<{ gameId: number }>) => {
    setSaving(true);
    setError(null);
    try {
      const { gameId } = await getGameId();
      libraryStore.getState().put(await api.addEntry(gameId, chosen.map((platform) => ({ platform, stillOwned: !gone, physical })), played));
      setAdded(t.added(name));
      setOpen(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setSaving(false);
    }
  };
  const wish = async (name: string, getGameId: () => Promise<{ gameId: number }>) => {
    setSaving(true);
    setError(null);
    try {
      const { gameId } = await getGameId();
      await api.wish(gameId);
      setAdded(t.wished(name));
      setOpen(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setSaving(false);
    }
  };
  const form = (name: string, hints: PlatformId[], getGameId: () => Promise<{ gameId: number }>, manual = false) => (
    <div className="add-form">
      {manual && (
        <>
          <p className="more-title">{t.whichGenre}</p>
          <div className="chips" role="group" aria-label={t.genres}>
            {ALL_GENRES.map((v) => <button key={v} type="button" className="chip" aria-pressed={genres.includes(v)} onClick={() => setGenres(flip(genres, v))}>{genreLabel(v)}</button>)}
          </div>
          <p className="more-title">{t.soloOrMulti}</p>
          <div className="chips" role="group" aria-label={t.modes}>
            {ALL_MODES.map((v) => <button key={v} type="button" className="chip" aria-pressed={modes.includes(v)} onClick={() => setModes(flip(modes, v))}>{modeLabel(v)}</button>)}
          </div>
        </>
      )}
      <p className="more-title">{t.whichPlatform}</p>
      <PlatformPicker hints={hints} chosen={chosen} onToggle={toggle} />
      <div className="add-opts">
        {chosen.some(canBePhysical) && <label className="check"><input type="checkbox" checked={physical} onChange={(e) => setPhysical(e.target.checked)} />{t.physical}</label>}
        <label className="check"><input type="checkbox" checked={gone} onChange={(e) => { setGone(e.target.checked); if (e.target.checked) setPlayed(true); }} />{t.gone}</label>
        <label className="check"><input type="checkbox" checked={played} onChange={(e) => setPlayed(e.target.checked)} />{t.played}</label>
      </div>
      {error && <p className="note" role="alert">{error}</p>}
      <div className="add-actions">
        <button type="button" className="btn" disabled={!chosen.length || saving} onClick={() => void save(name, getGameId)}>{saving ? t.adding : t.add}</button>
        <button type="button" className="link" disabled={saving} onClick={() => void wish(name, getGameId)}>{t.wish}</button>
      </div>
    </div>
  );
  const custom = q.trim();

  return (
    <div className="add">
      <input className="field add-input" type="search" autoFocus placeholder={me.features.igdb ? t.name : t.nameToAdd} aria-label={t.name} value={q} onChange={(e) => { setQ(e.target.value); setAdded(null); }} />
      {added && <p className="note" role="status">{added}</p>}
      {!me.features.igdb && <p className="note">{t.noDatabase}</p>}
      {state === 'down' && <p className="note" role="alert">{t.down}</p>}
      {state === 'searching' && !results && <p className="muted" aria-busy="true">{t.searching}</p>}
      {results && (
        <ul className="add-results">
          {results.map((g) => (
            <li key={g.igdbId} data-open={open === g.igdbId || undefined}>
              <button type="button" className="add-row" onClick={() => pick(g.igdbId)} aria-expanded={open === g.igdbId}>
                <span className="add-art"><Cover game={g} /></span>
                <span>
                  <b>{g.name}</b>
                  <span className="muted">{[yearOf(g.releaseDate), ...g.genres.slice(0, 3).map(genreLabel)].filter(Boolean).join(', ')}</span>
                  {owned.has(g.igdbId) && <span className="muted">{t.alreadyOwned}</span>}
                </span>
              </button>
              {open === g.igdbId && form(g.name, g.platformHints, () => api.saveGame(g.igdbId))}
            </li>
          ))}
          {!results.length && <li className="muted">{t.noResult(custom)}</li>}
        </ul>
      )}
      {custom.length >= 2 && (
        <div className="add-custom" data-open={open === 'custom' || undefined}>
          <button type="button" className="link" onClick={() => pick('custom')} aria-expanded={open === 'custom'}>{me.features.igdb ? t.addByHand(custom) : t.addNamed(custom)}</button>
          {open === 'custom' && form(custom, [], () => api.saveCustomGame({ name: custom, genres, modes }), true)}
        </div>
      )}
    </div>
  );
}
