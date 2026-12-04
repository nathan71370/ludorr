import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.ts';
import { commonGames, isMultiplayer } from '../common.ts';
import { Cover } from '../components/Cover.tsx';
import { PlatformStack } from '../components/PlatformBadge.tsx';
import { formatRating } from '../labels.ts';
import { go } from '../nav.ts';
import { useLibrary, useMe } from '../state.ts';
import type { Entry } from '../types.ts';
import { GameSheet } from './GameSheet.tsx';
import { Avatar, useMembers } from './Members.tsx';

/** « Bob », « Bob et Alice », « Bob, Alice et Zoé ». */
export function listNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`;
}

/** Les jeux que j'ai en commun avec les membres choisis. Le choix vit dans l'adresse : on peut revenir en arrière ou la partager. */
export function CommonGames({ ids, gameEntry }: { ids: number[]; gameEntry?: number }) {
  const me = useMe();
  const members = useMembers();
  const mine = useLibrary((s) => s.library);
  const [libraries, setLibraries] = useState<Record<number, Entry[] | 'error'>>({});
  const [multi, setMulti] = useState(false);

  const key = ids.join(',');
  useEffect(() => {
    for (const id of ids) {
      if (libraries[id] !== undefined && libraries[id] !== 'error') continue;
      api.library(id).then((l) => setLibraries((s) => ({ ...s, [id]: l }))).catch(() => setLibraries((s) => ({ ...s, [id]: 'error' })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const others = members && members !== 'error' ? members.filter((m) => m.userId !== me.userId) : [];
  const chosen = others.filter((m) => ids.includes(m.userId));
  const loaded = chosen.every((m) => Array.isArray(libraries[m.userId]));
  const failed = chosen.some((m) => libraries[m.userId] === 'error');
  const all = useMemo(
    () => (loaded && chosen.length ? commonGames(mine, chosen.map((m) => libraries[m.userId] as Entry[])) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mine, libraries, loaded, chosen.map((m) => m.userId).join(',')],
  );
  const shown = multi ? all.filter((c) => isMultiplayer(c.mine.game)) : all;

  if (members === 'error') return <div className="empty"><p>La liste des membres est indisponible pour le moment.</p><button type="button" className="btn" onClick={() => location.reload()}>Réessayer</button></div>;
  if (!members) return <p className="muted" aria-busy="true">Chargement des membres</p>;
  if (!others.length) return <div className="empty"><p>Tu es seul ici pour l’instant.</p><p className="muted">Les autres membres apparaîtront dès qu’ils auront accès à Ludorr.</p></div>;

  const base = (list: number[]) => `#/commun${list.length ? `/${list.join(',')}` : ''}`;
  const toggle = (id: number) => go(base(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const here = base(chosen.map((m) => m.userId));
  const open = gameEntry === undefined ? undefined : mine.find((e) => e.id === gameEntry);
  const group = [{ pseudo: me.pseudo, avatarUrl: me.avatarUrl }, ...chosen];
  const withNames = listNames(chosen.map((m) => m.pseudo));

  return (
    <>
      <div className="common-who">
        <span className="muted">Avec qui ?</span>
        <div className="chips" role="group" aria-label="Personnes à comparer">
          {others.map((m) => (
            <button key={m.userId} type="button" className="chip chip-who" aria-pressed={ids.includes(m.userId)} onClick={() => toggle(m.userId)}>
              <Avatar m={m} />{m.pseudo}
            </button>
          ))}
        </div>
      </div>

      {!chosen.length ? (
        <div className="empty"><p>Choisis une ou plusieurs personnes.</p><p className="muted">Tu verras les jeux que vous avez tous dans votre bibliothèque.</p></div>
      ) : failed ? (
        <div className="empty"><p>Une des bibliothèques n’a pas pu être chargée.</p><button type="button" className="btn" onClick={() => location.reload()}>Réessayer</button></div>
      ) : !loaded ? (
        <p className="muted" aria-busy="true">Comparaison des bibliothèques</p>
      ) : !all.length ? (
        <div className="empty"><p>Aucun jeu en commun avec {withNames}.</p>{chosen.length > 1 && <p className="muted">Retire une personne pour élargir.</p>}</div>
      ) : (
        <>
          <div className="common-bar">
            <p><strong>{shown.length} jeu{shown.length > 1 ? 'x' : ''}</strong> en commun avec {withNames}<span className="muted">, du mieux noté par le groupe au moins bien noté</span></p>
            <button type="button" className="chip" aria-pressed={multi} onClick={() => setMulti((v) => !v)}>Jouables à plusieurs</button>
          </div>
          {shown.length ? (
            <ul className="common-grid">
              {shown.map((c) => {
                const e = c.mine;
                return (
                  <li key={e.id}>
                    <a className="common-card" href={`${here}/jeu/${e.id}`}>
                      <span className="card-art">
                        <Cover game={e.game} />
                        {c.average !== null && <span className="sticker" aria-label={`Moyenne du groupe : ${formatRating(Math.round(c.average * 10) / 10)} sur 10`}>{formatRating(Math.round(c.average * 10) / 10)}</span>}
                        <PlatformStack entry={e} />
                      </span>
                      <span className="card-name">{e.game.name}</span>
                      <span className="common-notes">
                        {group.map((m, i) => (
                          <span key={i} title={c.ratings[i] === null ? `${m.pseudo} ne l’a pas noté` : `${m.pseudo} : ${formatRating(c.ratings[i]!)} sur 10`}>
                            <Avatar m={m} /><b className={c.ratings[i] === null ? 'muted' : undefined}>{c.ratings[i] === null ? '–' : formatRating(c.ratings[i]!)}</b>
                          </span>
                        ))}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="empty"><p>Aucun de ces jeux ne se joue à plusieurs.</p><button type="button" className="btn" onClick={() => setMulti(false)}>Voir tous les jeux en commun</button></div>
          )}
        </>
      )}
      {open && <GameSheet entry={open} onClose={() => go(here)} />}
    </>
  );
}
