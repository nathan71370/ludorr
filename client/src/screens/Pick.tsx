import { useEffect, useState } from 'react';
import { Suggestions } from './Suggestions.tsx';
import { api, ApiError } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { ownershipsInOrder } from '../libraryView.ts';
import { PlatformBadge } from '../components/PlatformBadge.tsx';
import { formatPlaytime, formatRating, genreLabel, modeLabel, platformOf, themeLabel, yearOf, progressLabel } from '../labels.ts';
import { playtime } from '../libraryView.ts';
import { msgs, tr } from '../i18n.ts';
import { useMe } from '../state.ts';
import { PROGRESS, type PickFilters, type PickResult, type Vocabulary } from '../types.ts';

const M = msgs(
  {
    examples: ['Un jeu de simulation récent que je n’ai jamais joué', 'Un truc multijoueur', 'Un RPG que j’ai adoré', 'Un jeu d’horreur en coop'].join('|'),
    nameGenre: 'le genre', nameTheme: 'le thème', nameMode: 'le mode de jeu', namePlatform: 'la plateforme', namePlayed: '« joué ou non »', nameProgress: 'l’avancement', progressQ: 'Où j’en suis', nameRated: '« noté ou non »',
    nameMinRating: 'la note minimale', nameRelease: 'la date de sortie', nameStillOwned: '« que je possède encore »', namePlaytime: 'le temps de jeu', nameLength: 'la durée du jeu', shortGame: (time: string) => `Fini en moins de ${time}`, longGame: (time: string) => `Au moins ${time} pour le finir`, lengthQ: 'Durée pour le finir', nameText: 'le mot cherché',
    neverPlayed: 'Jamais joué', alreadyPlayed: 'Déjà joué', alreadyRated: 'Déjà noté', notRatedYet: 'Pas encore noté', evenGone: 'Même si je ne l’ai plus',
    ratedAtLeast: (rating: string) => `Noté ${rating} ou plus`, releasedAfter: (year: string) => `Sorti après ${year}`, releasedBefore: (year: string) => `Sorti avant ${year}`,
    lessThan: (time: string) => `Moins de ${time} de jeu`, quoted: (text: string) => `« ${text} »`,
    failed: 'La pioche a échoué. Réessaie.', ask: 'De quoi as-tu envie ?', searching: 'Je cherche', find: 'Trouver un jeu', surprise: 'Surprends-moi',
    keywordsNote: 'Sans assistant configuré, la phrase est comprise par mots-clés : « multijoueur », « récent », « jamais joué », un genre, une plateforme.',
    keyInvite: 'Pour qu’elle soit vraiment comprise, ajoute ta propre clé (gratuite) dans les ', keyInviteLink: 'réglages', keyInviteEnd: '.',
    understood: 'J’ai compris :', noCriteria: 'Aucun critère : je pioche dans toute ta bibliothèque.', removeCriterion: (label: string) => `Retirer le critère ${label}`,
    byKeywords: '(compris par mots-clés, l’assistant n’a pas répondu)', adjust: 'Ajuster les critères', genres: 'Genres', mode: 'Mode de jeu', platforms: 'Plateformes', playedQ: 'Déjà joué ?',
    youNever: 'Tu n’y as jamais joué.', youPlayedFor: (time: string) => `Tu y as joué ${time}.`, youPlayed: 'Tu y as déjà joué.',
    another: 'Un autre', seeSheet: 'Voir la fiche', matches: (n: number) => (n === 1 ? 'C’est le seul jeu qui correspond.' : `${n} jeux correspondent.`),
    seenAll: (n: number) => `Tu as fait le tour des ${n} jeux qui correspondent.`, restart: 'Recommencer', noMatch: 'Aucun jeu de ta bibliothèque ne correspond.',
    includeGone: 'Inclure les jeux que je n’ai plus', removeFilter: (name: string) => `Retirer ${name}`,
  },
  {
    examples: ['A recent simulation game I’ve never played', 'Something multiplayer', 'An RPG I loved', 'A co-op horror game'].join('|'),
    nameGenre: 'the genre', nameTheme: 'the theme', nameMode: 'the game mode', namePlatform: 'the platform', namePlayed: '“played or not”', nameProgress: 'the progress', progressQ: 'Where I’m at', nameRated: '“rated or not”',
    nameMinRating: 'the minimum score', nameRelease: 'the release date', nameStillOwned: '“that I still own”', namePlaytime: 'the playtime', nameLength: 'the game length', shortGame: (time) => `Finished in under ${time}`, longGame: (time) => `At least ${time} to finish`, lengthQ: 'Time to finish', nameText: 'the search word',
    neverPlayed: 'Never played', alreadyPlayed: 'Already played', alreadyRated: 'Already rated', notRatedYet: 'Not rated yet', evenGone: 'Even if I no longer own it',
    ratedAtLeast: (rating) => `Rated ${rating} or higher`, releasedAfter: (year) => `Released after ${year}`, releasedBefore: (year) => `Released before ${year}`,
    lessThan: (time) => `Less than ${time} played`, quoted: (text) => `“${text}”`,
    failed: 'The draw failed. Try again.', ask: 'What are you in the mood for?', searching: 'Searching', find: 'Find a game', surprise: 'Surprise me',
    keywordsNote: 'With no assistant set up, your sentence is read by keywords: “multiplayer”, “recent”, “never played”, a genre, a platform.',
    keyInvite: 'To have it really understood, add your own (free) key in the ', keyInviteLink: 'settings', keyInviteEnd: '.',
    understood: 'I understood:', noCriteria: 'No criteria: I’m drawing from your whole library.', removeCriterion: (label) => `Remove the criterion ${label}`,
    byKeywords: '(read by keywords, the assistant didn’t answer)', adjust: 'Adjust the criteria', genres: 'Genres', mode: 'Game mode', platforms: 'Platforms', playedQ: 'Already played?',
    youNever: 'You’ve never played it.', youPlayedFor: (time) => `You’ve played it for ${time}.`, youPlayed: 'You’ve already played it.',
    another: 'Another one', seeSheet: 'View the game page', matches: (n) => (n === 1 ? 'It’s the only game that matches.' : `${n} games match.`),
    seenAll: (n) => (n === 1 ? 'You’ve seen the only game that matches.' : `You’ve been through all ${n} games that match.`), restart: 'Start over', noMatch: 'No game in your library matches.',
    includeGone: 'Include games I no longer own', removeFilter: (name) => `Remove ${name}`,
  },
);
type T = typeof M.fr;
const filterNames = (t: T): Record<keyof PickFilters, string> => ({
  genres: t.nameGenre, themes: t.nameTheme, modes: t.nameMode, platforms: t.namePlatform, played: t.namePlayed, progress: t.nameProgress, rated: t.nameRated, minRating: t.nameMinRating,
  releasedAfter: t.nameRelease, releasedBefore: t.nameRelease, stillOwned: t.nameStillOwned, maxPlaytimeMinutes: t.namePlaytime, maxTimeToBeatMinutes: t.nameLength, minTimeToBeatMinutes: t.nameLength, text: t.nameText,
});

type Chip = { key: string; label: string; without: PickFilters };
/** Une pastille par critère compris, avec les filtres qu'on obtient en la retirant. */
function chipsOf(f: PickFilters, t: T): Chip[] {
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
  if (f.played === 'never') one('played', t.neverPlayed);
  if (f.played === 'played') one('played', t.alreadyPlayed);
  if (f.progress) one('progress', progressLabel(f.progress));
  if (f.rated === true) one('rated', t.alreadyRated);
  if (f.rated === false) one('rated', t.notRatedYet);
  if (f.minRating !== undefined) one('minRating', t.ratedAtLeast(formatRating(f.minRating)));
  if (f.releasedAfter) one('releasedAfter', t.releasedAfter(f.releasedAfter.slice(0, 4)));
  if (f.releasedBefore) one('releasedBefore', t.releasedBefore(f.releasedBefore.slice(0, 4)));
  if (f.maxPlaytimeMinutes !== undefined) one('maxPlaytimeMinutes', t.lessThan(formatPlaytime(f.maxPlaytimeMinutes)));
  if (f.maxTimeToBeatMinutes !== undefined) one('maxTimeToBeatMinutes', t.shortGame(formatPlaytime(f.maxTimeToBeatMinutes)));
  if (f.minTimeToBeatMinutes !== undefined) one('minTimeToBeatMinutes', t.longGame(formatPlaytime(f.minTimeToBeatMinutes)));
  if (f.text) one('text', t.quoted(f.text));
  if (f.stillOwned === false) one('stillOwned', t.evenGone);
  return out;
}

const toggle = <T,>(list: T[] | undefined, v: T): T[] | undefined => {
  const next = list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v];
  return next.length ? next : undefined;
};

export function Pick() {
  const t = tr(M);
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
      setError(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setBusy(false);
    }
  };
  const ask = (s: string) => { setSentence(s); if (s.trim()) void run({ sentence: s.trim() }); };
  const withFilters = (filters: PickFilters) => void run({ filters });
  const f = result?.filters ?? {};
  const e = result?.entry ?? null;
  const chips = result ? chipsOf(f, t) : [];

  return (
    <div className="pick">
      <form className="pick-form" onSubmit={(ev) => { ev.preventDefault(); ask(sentence); }}>
        <label className="sr" htmlFor="pick-q">{t.ask}</label>
        <input id="pick-q" className="field pick-input" placeholder={t.ask} value={sentence} onChange={(ev) => setSentence(ev.target.value)} maxLength={300} autoComplete="off" />
        <button type="submit" className="btn" disabled={busy || !sentence.trim()}>{busy ? t.searching : t.find}</button>
      </form>
      {!result && (
        <div className="chips">
          {t.examples.split('|').map((x) => <button key={x} type="button" className="chip" onClick={() => ask(x)}>{x}</button>)}
          <button type="button" className="chip" onClick={() => withFilters({})}>{t.surprise}</button>
        </div>
      )}
      {!me.features.llm && !result && <p className="note">{t.keywordsNote}{me.features.llmKeys && <> {t.keyInvite}<a className="link" href="#/reglages">{t.keyInviteLink}</a>{t.keyInviteEnd}</>}</p>}
      {!result && me.authMode !== 'none' && <Suggestions />}
      {error && <p className="note" role="alert">{error}</p>}

      {result && (
        <>
          <div className="pick-understood">
            <span className="muted">{chips.length ? t.understood : t.noCriteria}</span>
            {chips.map((c) => (
              <button key={c.key} type="button" className="chip chip-x" aria-pressed="true" onClick={() => withFilters(c.without)} aria-label={t.removeCriterion(c.label)}>{c.label}<span aria-hidden="true">×</span></button>
            ))}
            {result.source === 'keywords' && me.features.llm && <span className="muted">{t.byKeywords}</span>}
          </div>

          {vocab && (
            <details className="pick-adjust">
              <summary className="link">{t.adjust}</summary>
              <div className="more-panel-static">
                <p className="more-title">{t.genres}</p>
                <div className="chips">{vocab.genres.map((g) => <button key={g} type="button" className="chip" aria-pressed={!!f.genres?.includes(g)} onClick={() => withFilters({ ...f, genres: toggle(f.genres, g) })}>{genreLabel(g)}</button>)}</div>
                <p className="more-title">{t.mode}</p>
                <div className="chips">{['Single player', 'Multiplayer', 'Co-operative', 'Split screen'].map((m) => <button key={m} type="button" className="chip" aria-pressed={!!f.modes?.includes(m)} onClick={() => withFilters({ ...f, modes: toggle(f.modes, m) })}>{modeLabel(m)}</button>)}</div>
                <p className="more-title">{t.platforms}</p>
                <div className="chips">{vocab.platforms.map((p) => <button key={p} type="button" className="chip" aria-pressed={!!f.platforms?.includes(p)} onClick={() => withFilters({ ...f, platforms: toggle(f.platforms, p) })}>{platformOf(p).short}</button>)}</div>
                <p className="more-title">{t.progressQ}</p>
                <div className="chips">{PROGRESS.map((p) => <button key={p} type="button" className="chip" aria-pressed={f.progress === p} onClick={() => withFilters({ ...f, progress: f.progress === p ? undefined : p })}>{progressLabel(p)}</button>)}</div>
                <p className="more-title">{t.lengthQ}</p>
                <div className="chips">
                  <button type="button" className="chip" aria-pressed={f.maxTimeToBeatMinutes !== undefined} onClick={() => withFilters({ ...f, minTimeToBeatMinutes: undefined, maxTimeToBeatMinutes: f.maxTimeToBeatMinutes === undefined ? 600 : undefined })}>{t.shortGame(formatPlaytime(600))}</button>
                  <button type="button" className="chip" aria-pressed={f.minTimeToBeatMinutes !== undefined} onClick={() => withFilters({ ...f, maxTimeToBeatMinutes: undefined, minTimeToBeatMinutes: f.minTimeToBeatMinutes === undefined ? 1800 : undefined })}>{t.longGame(formatPlaytime(1800))}</button>
                </div>
                <p className="more-title">{t.playedQ}</p>
                <div className="chips">
                  <button type="button" className="chip" aria-pressed={f.played === 'never'} onClick={() => withFilters({ ...f, played: f.played === 'never' ? undefined : 'never' })}>{t.neverPlayed}</button>
                  <button type="button" className="chip" aria-pressed={f.played === 'played'} onClick={() => withFilters({ ...f, played: f.played === 'played' ? undefined : 'played' })}>{t.alreadyPlayed}</button>
                  <button type="button" className="chip" aria-pressed={f.stillOwned === false} onClick={() => withFilters({ ...f, stillOwned: f.stillOwned === false ? undefined : false })}>{t.evenGone}</button>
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
                <p>{e.neverPlayed ? t.youNever : playtime(e) > 0 ? t.youPlayedFor(formatPlaytime(playtime(e))) : t.youPlayed}</p>
                <div className="pick-actions">
                  <button type="button" className="btn" disabled={busy} onClick={() => void run({ filters: f }, seen)}>{t.another}</button>
                  <a className="btn btn-quiet" href={`#/jeu/${e.id}`}>{t.seeSheet}</a>
                </div>
                <p className="muted">{t.matches(result.candidates)}</p>
              </div>
            </article>
          ) : result.candidates > 0 ? (
            <div className="empty">
              <p>{t.seenAll(result.candidates)}</p>
              <button type="button" className="btn" onClick={() => void run({ filters: f })}>{t.restart}</button>
            </div>
          ) : (
            <div className="empty">
              <p>{t.noMatch}</p>
              {result.loosen && <button type="button" className="btn" onClick={() => withFilters({ ...f, [result.loosen!]: result.loosen === 'stillOwned' ? false : undefined })}>{result.loosen === 'stillOwned' ? t.includeGone : t.removeFilter(filterNames(t)[result.loosen])}</button>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
