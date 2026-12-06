import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { msgs, tr } from '../i18n.ts';
import { go } from '../nav.ts';
import { listNames } from '../people.ts';
import { useLibrary, useMe } from '../state.ts';
import type { Vote } from '../types.ts';

const M = msgs(
  {
    loading: 'Chargement du vote', gone: 'Ce vote n’existe plus, ou tu n’en fais pas partie.', back: 'Retour aux membres',
    by: (name: string) => `Vote lancé par ${name}`, mine: 'Ton vote', hint: 'Coche tous les jeux qui te vont, puis valide.', closedHint: 'Le vote est clos.',
    voted: 'a voté', waiting: 'n’a pas encore voté',
    send: 'Valider mon vote', change: 'Changer mon vote', sent: 'Ton vote est pris en compte. Tu peux encore le changer tant que le vote est ouvert.',
    votes: (n: number) => (n === 0 ? 'aucune voix' : n === 1 ? '1 voix' : `${n} voix`),
    close: 'Clore le vote', cancel: 'Annuler le vote', confirmCancel: 'Annuler ce vote ? Les voix seront perdues.',
    remove: (name: string) => `Retirer ${name} du vote`, add: 'Proposer un autre jeu', addHint: 'Les autres jeux que tout le monde a :', closeAdd: 'Fermer',
    winner: 'On joue à', tie: 'Égalité : le sort a tranché.', open: 'Ouvrir le jeu', results: 'Les voix', again: 'Lancer un nouveau vote',
    failed: 'Ça n’a pas marché. Réessaie.',
  },
  {
    loading: 'Loading the vote', gone: 'This vote no longer exists, or you’re not part of it.', back: 'Back to members',
    by: (name) => `Vote started by ${name}`, mine: 'Your vote', hint: 'Tick every game that suits you, then confirm.', closedHint: 'The vote is closed.',
    voted: 'has voted', waiting: 'hasn’t voted yet',
    send: 'Confirm my vote', change: 'Change my vote', sent: 'Your vote is in. You can still change it while the vote is open.',
    votes: (n) => (n === 0 ? 'no votes' : n === 1 ? '1 vote' : `${n} votes`),
    close: 'Close the vote', cancel: 'Cancel the vote', confirmCancel: 'Cancel this vote? The votes will be lost.',
    remove: (name) => `Remove ${name} from the vote`, add: 'Suggest another game', addHint: 'The other games everyone owns:', closeAdd: 'Close',
    winner: 'We’re playing', tie: 'It was a tie: chance decided.', open: 'Open the game', results: 'The votes', again: 'Start a new vote',
    failed: 'That didn’t work. Try again.',
  },
);

/** Un vote pour choisir à quoi jouer : on coche les jeux qui nous vont, le plus approuvé gagne. */
export function VotePage({ id }: { id: number }) {
  const t = tr(M);
  const library = useLibrary((s) => s.library);
  const meId = useMe().userId;
  const [vote, setVote] = useState<Vote | null | 'gone'>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const touched = useRef(false);

  // Ce que je coche n'est pas écrasé par les rafraîchissements tant que je n'ai pas validé.
  const take = (v: Vote) => {
    setVote(v);
    if (!touched.current) setPicked(new Set(v.options.filter((o) => o.mine).map((o) => o.game.id)));
  };
  useEffect(() => {
    let alive = true;
    touched.current = false;
    setVote(null);
    const load = () => api.vote(id).then((v) => { if (alive) take(v); }).catch((err) => { if (alive && err instanceof ApiError && err.status === 404) setVote('gone'); });
    void load();
    // Les voix des autres arrivent toutes seules.
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 4000);
    return () => { alive = false; clearInterval(timer); };
  }, [id]);

  if (vote === null) return <p className="muted" aria-busy="true">{t.loading}</p>;
  if (vote === 'gone') return <div className="empty"><p>{t.gone}</p><a className="btn" href="#/membres">{t.back}</a></div>;

  const run = (p: Promise<Vote>) => { setError(null); p.then((v) => { touched.current = false; take(v); }).catch((err) => setError(err instanceof ApiError ? err.message : t.failed)); };
  const iVoted = vote.members.find((m) => m.userId === meId)?.voted ?? false;
  const best = Math.max(0, ...vote.options.map((o) => o.voters.length));
  const tied = vote.options.filter((o) => o.voters.length === best).length > 1;
  const launch = vote.winner ? library.find((e) => e.game.id === vote.winner!.id)?.ownerships.find((o) => o.launchUrl)?.launchUrl : null;
  const same = picked.size === vote.options.filter((o) => o.mine).length && vote.options.every((o) => o.mine === picked.has(o.game.id));

  return (
    <div className="vote">
      <p className="vote-by">{vote.mine ? t.mine : t.by(vote.by.pseudo)}</p>
      <ul className="vote-people">
        {vote.members.map((m) => (
          <li key={m.userId} data-voted={m.voted || undefined} title={`${m.pseudo} ${m.voted ? t.voted : t.waiting}`}>
            <span aria-hidden="true">{m.voted ? '✓' : '…'}</span>{m.pseudo}<span className="sr-only"> {m.voted ? t.voted : t.waiting}</span>
          </li>
        ))}
      </ul>

      {!vote.open && vote.winner && (
        <section className="vote-winner">
          <div className="vote-winner-art"><Cover game={vote.winner} eager /></div>
          <div>
            <p className="muted">{t.winner}</p>
            <h2>{vote.winner.name}</h2>
            {tied && <p className="muted">{t.tie}</p>}
            {launch && <a className="btn" href={launch}>{t.open}</a>}
          </div>
        </section>
      )}

      <p className="muted">{vote.open ? t.hint : t.results}</p>
      <ul className="vote-options">
        {vote.options.map((o) => {
          const on = vote.open ? picked.has(o.game.id) : o.mine;
          return (
            <li key={o.game.id}>
              <button
                type="button" className="vote-card" aria-pressed={on} disabled={!vote.open}
                onClick={() => { touched.current = true; setPicked((s) => { const n = new Set(s); if (n.has(o.game.id)) n.delete(o.game.id); else n.add(o.game.id); return n; }); }}
              >
                <span className="card-art"><Cover game={o.game} />{on && <span className="vote-tick" aria-hidden="true">✓</span>}</span>
                <span className="card-name">{o.game.name}</span>
                <span className="vote-count" data-best={(!vote.open && o.voters.length === best && best > 0) || undefined}>{t.votes(o.voters.length)}</span>
                {o.voters.length > 0 && <span className="muted vote-voters">{listNames(o.voters.map((w) => w.pseudo))}</span>}
              </button>
              {vote.open && vote.mine && vote.options.length > 2 && (
                <button type="button" className="vote-remove" aria-label={t.remove(o.game.name)} title={t.remove(o.game.name)} onClick={() => run(api.voteOption(vote.id, o.game.id, false))}>×</button>
              )}
            </li>
          );
        })}
      </ul>

      {error && <p className="note" role="alert">{error}</p>}

      {vote.open ? (
        <div className="vote-actions">
          <button type="button" className="btn" disabled={picked.size === 0 || (iVoted && same)} onClick={() => run(api.voteBallot(vote.id, [...picked]))}>{iVoted ? t.change : t.send}</button>
          {vote.mine && <button type="button" className="btn btn-quiet" onClick={() => run(api.voteClose(vote.id))}>{t.close}</button>}
          {vote.mine && vote.canAdd.length > 0 && vote.options.length < 8 && <button type="button" className="link" onClick={() => setAdding((v) => !v)}>{adding ? t.closeAdd : t.add}</button>}
          {vote.mine && <button type="button" className="link danger" onClick={() => { if (confirm(t.confirmCancel)) void api.voteCancel(vote.id).then(() => go('#/membres')); }}>{t.cancel}</button>}
        </div>
      ) : (
        <div className="vote-actions"><a className="link" href="#/commun">{t.again}</a></div>
      )}
      {vote.open && iVoted && same && <p className="muted" role="status">{t.sent}</p>}

      {vote.open && adding && (
        <div className="vote-add">
          <p className="muted">{t.addHint}</p>
          <div className="chips">
            {vote.canAdd.map((g) => <button key={g.id} type="button" className="chip" onClick={() => run(api.voteOption(vote.id, g.id, true))}>{g.name}</button>)}
          </div>
        </div>
      )}
    </div>
  );
}

const B = msgs(
  { running: (name: string) => `Vote en cours, lancé par ${name}`, mine: 'Ton vote est en cours', go: 'Voter', see: 'Voir', done: (game: string) => `Vote clos : on joue à ${game}` },
  { running: (name) => `Vote in progress, started by ${name}`, mine: 'Your vote is in progress', go: 'Vote', see: 'See', done: (game) => `Vote closed: we’re playing ${game}` },
);

/** Les votes auxquels je participe, à poser en haut d'une page. Rien s'il n'y en a pas. */
export function VoteBanners() {
  const t = tr(B);
  const meId = useMe().userId;
  const [votes, setVotes] = useState<Vote[]>([]);
  useEffect(() => { api.votes().then(setVotes).catch(() => {}); }, []);
  if (!votes.length) return null;
  return (
    <ul className="vote-banners">
      {votes.map((v) => (
        <li key={v.id}>
          <a className="note note-link" href={`#/vote/${v.id}`}>
            <span>{v.open ? (v.mine ? t.mine : t.running(v.by.pseudo)) : t.done(v.winner?.name ?? '')}</span>
            <b>{v.open && !v.members.find((x) => x.userId === meId)?.voted ? t.go : t.see}</b>
          </a>
        </li>
      ))}
    </ul>
  );
}
