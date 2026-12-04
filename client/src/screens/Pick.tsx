import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { ownershipsInOrder } from '../libraryView.ts';
import { PlatformBadge } from '../components/PlatformBadge.tsx';
import { formatPlaytime, formatRating, genreLabel, modeLabel, platformOf, themeLabel, yearOf } from '../labels.ts';
import { playtime } from '../libraryView.ts';
import { useMe } from '../state.ts';
import type { PickFilters, PickResult, Vocabulary } from '../types.ts';

const EXAMPLES = ['Un jeu de simulation récent que je n’ai jamais joué', 'Un truc multijoueur', 'Un RPG que j’ai adoré', 'Un jeu d’horreur en coop'];
const FILTER_NAMES: Record<keyof PickFilters, string> = {
  genres: 'le genre', themes: 'le thème', modes: 'le mode de jeu', platforms: 'la plateforme', played: '« joué ou non »', rated: '« noté ou non »', minRating: 'la note minimale',
  releasedAfter: 'la date de sortie', releasedBefore: 'la date de sortie', stillOwned: '« que je possède encore »', maxPlaytimeMinutes: 'le temps de jeu', text: 'le mot cherché',
};

type Chip = { key: string; label: string; without: PickFilters };
/** Une pastille par critère compris, avec les filtres qu'on obtient en la retirant. */
function chipsOf(f: PickFilters): Chip[] {
  const out: Chip[] = [];
  const list = <K extends 'genres' | 'themes' | 'modes' | 'platforms'>(k: K, label: (v: string) => string) => {
    for (const v of (f[k] ?? []) as string[]) {
      const rest = ((f[k] ?? []) as string[]).filter((x) => x !== v);
      out.push({ key: `${k}:${v}`, label: label(v), without: { ...f, [k]: rest.length ? rest : undefined } });
    }
  };
  list('genres', genreLabel);
  list('themes', themeLabel);
  list('modes', modeLabel);
  list('platforms', (p) => platformOf(p as never).short);
  const one = (k: keyof PickFilters, label: string) => out.push({ key: k, label, without: { ...f, [k]: undefined } });
  if (f.played === 'never') one('played', 'Jamais joué');
  if (f.played === 'played') one('played', 'Déjà joué');
  if (f.rated === true) one('rated', 'Déjà noté');
  if (f.rated === false) one('rated', 'Pas encore noté');
  if (f.minRating !== undefined) one('minRating', `Noté ${formatRating(f.minRating)} ou plus`);
  if (f.releasedAfter) one('releasedAfter', `Sorti après ${f.releasedAfter.slice(0, 4)}`);
  if (f.releasedBefore) one('releasedBefore', `Sorti avant ${f.releasedBefore.slice(0, 4)}`);
  if (f.maxPlaytimeMinutes !== undefined) one('maxPlaytimeMinutes', `Moins de ${formatPlaytime(f.maxPlaytimeMinutes)} de jeu`);
  if (f.text) one('text', `« ${f.text} »`);
  if (f.stillOwned === false) one('stillOwned', 'Même si je ne l’ai plus');
  return out;
}

const toggle = <T,>(list: T[] | undefined, v: T): T[] | undefined => {
  const next = list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v];
  return next.length ? next : undefined;
};

export function Pick() {
  const me = useMe();
  const [sentence, setSentence] = useState('');
  const [result, setResult] = useState<PickResult | null>(null);
  const [seen, setSeen] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vocab, setVocab] = useState<Vocabulary | null>(null);
  useEffect(() => { api.vocabulary().then(setVocab).catch(() => {}); }, []);

  const run = async (req: { sentence?: string; filters?: PickFilters }, exclude: number[] = []) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.pick({ ...req, exclude });
      setResult(res);
      setSeen(res.entry ? [...exclude, res.entry.id] : exclude);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'La pioche a échoué. Réessaie.');
    } finally {
      setBusy(false);
    }
  };
  const ask = (s: string) => { setSentence(s); if (s.trim()) void run({ sentence: s.trim() }); };
  const withFilters = (filters: PickFilters) => void run({ filters });
  const f = result?.filters ?? {};
  const e = result?.entry ?? null;
  const chips = result ? chipsOf(f) : [];

  return (
    <div className="pick">
      <form className="pick-form" onSubmit={(ev) => { ev.preventDefault(); ask(sentence); }}>
        <label className="sr" htmlFor="pick-q">De quoi as-tu envie ?</label>
        <input id="pick-q" className="field pick-input" placeholder="De quoi as-tu envie ?" value={sentence} onChange={(ev) => setSentence(ev.target.value)} maxLength={300} autoComplete="off" />
        <button type="submit" className="btn" disabled={busy || !sentence.trim()}>{busy ? 'Je cherche' : 'Trouver un jeu'}</button>
      </form>
      {!result && (
        <div className="chips">
          {EXAMPLES.map((x) => <button key={x} type="button" className="chip" onClick={() => ask(x)}>{x}</button>)}
          <button type="button" className="chip" onClick={() => withFilters({})}>Surprends-moi</button>
        </div>
      )}
      {!me.features.llm && !result && <p className="note">Sans assistant configuré, la phrase est comprise par mots-clés : « multijoueur », « récent », « jamais joué », un genre, une plateforme.</p>}
      {error && <p className="note" role="alert">{error}</p>}

      {result && (
        <>
          <div className="pick-understood">
            <span className="muted">{chips.length ? 'J’ai compris :' : 'Aucun critère : je pioche dans toute ta bibliothèque.'}</span>
            {chips.map((c) => (
              <button key={c.key} type="button" className="chip chip-x" aria-pressed="true" onClick={() => withFilters(c.without)} aria-label={`Retirer le critère ${c.label}`}>{c.label}<span aria-hidden="true">×</span></button>
            ))}
            {result.source === 'keywords' && me.features.llm && <span className="muted">(compris par mots-clés, l’assistant n’a pas répondu)</span>}
          </div>

          {vocab && (
            <details className="pick-adjust">
              <summary className="link">Ajuster les critères</summary>
              <div className="more-panel-static">
                <p className="more-title">Genres</p>
                <div className="chips">{vocab.genres.map((g) => <button key={g} type="button" className="chip" aria-pressed={!!f.genres?.includes(g)} onClick={() => withFilters({ ...f, genres: toggle(f.genres, g) })}>{genreLabel(g)}</button>)}</div>
                <p className="more-title">Mode de jeu</p>
                <div className="chips">{['Single player', 'Multiplayer', 'Co-operative', 'Split screen'].map((m) => <button key={m} type="button" className="chip" aria-pressed={!!f.modes?.includes(m)} onClick={() => withFilters({ ...f, modes: toggle(f.modes, m) })}>{modeLabel(m)}</button>)}</div>
                <p className="more-title">Plateformes</p>
                <div className="chips">{vocab.platforms.map((p) => <button key={p} type="button" className="chip" aria-pressed={!!f.platforms?.includes(p)} onClick={() => withFilters({ ...f, platforms: toggle(f.platforms, p) })}>{platformOf(p).short}</button>)}</div>
                <p className="more-title">Déjà joué ?</p>
                <div className="chips">
                  <button type="button" className="chip" aria-pressed={f.played === 'never'} onClick={() => withFilters({ ...f, played: f.played === 'never' ? undefined : 'never' })}>Jamais joué</button>
                  <button type="button" className="chip" aria-pressed={f.played === 'played'} onClick={() => withFilters({ ...f, played: f.played === 'played' ? undefined : 'played' })}>Déjà joué</button>
                  <button type="button" className="chip" aria-pressed={f.stillOwned === false} onClick={() => withFilters({ ...f, stillOwned: f.stillOwned === false ? undefined : false })}>Même si je ne l’ai plus</button>
                </div>
              </div>
            </details>
          )}

          {e ? (
            <article className="pick-result" aria-live="polite">
              <a className="pick-art" href={`#/jeu/${e.id}`}>
                <Cover game={e.game} eager />
                {e.rating !== null && <span className="sticker sticker-xl">{formatRating(e.rating)}</span>}
              </a>
              <div className="pick-info">
                <h2>{e.game.name}</h2>
                <p className="muted">{[yearOf(e.game.releaseDate), ...e.game.genres.map(genreLabel)].filter(Boolean).join(', ')}</p>
                {e.game.modes.length > 0 && <p className="muted">{e.game.modes.map(modeLabel).join(', ')}</p>}
                <p className="card-badges">{ownershipsInOrder(e).map((o) => <PlatformBadge key={o.platform} id={o.platform} gone={!o.stillOwned} />)}</p>
                <p>{e.neverPlayed ? 'Tu n’y as jamais joué.' : playtime(e) > 0 ? `Tu y as joué ${formatPlaytime(playtime(e))}.` : 'Tu y as déjà joué.'}</p>
                <div className="pick-actions">
                  <button type="button" className="btn" disabled={busy} onClick={() => void run({ filters: f }, seen)}>Un autre</button>
                  <a className="btn btn-quiet" href={`#/jeu/${e.id}`}>Voir la fiche</a>
                </div>
                <p className="muted">{result.candidates === 1 ? 'C’est le seul jeu qui correspond.' : `${result.candidates} jeux correspondent.`}</p>
              </div>
            </article>
          ) : result.candidates > 0 ? (
            <div className="empty">
              <p>Tu as fait le tour des {result.candidates} jeux qui correspondent.</p>
              <button type="button" className="btn" onClick={() => void run({ filters: f })}>Recommencer</button>
            </div>
          ) : (
            <div className="empty">
              <p>Aucun jeu de ta bibliothèque ne correspond.</p>
              {result.loosen && <button type="button" className="btn" onClick={() => withFilters({ ...f, [result.loosen!]: result.loosen === 'stillOwned' ? false : undefined })}>{result.loosen === 'stillOwned' ? 'Inclure les jeux que je n’ai plus' : `Retirer ${FILTER_NAMES[result.loosen]}`}</button>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
