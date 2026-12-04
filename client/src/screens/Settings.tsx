import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { libraryStore, useMe } from '../state.ts';
import { LocalAccount } from './LocalAccount.tsx';
import type { LinkInfo, Provider, SyncJob } from '../types.ts';

const NAMES: Record<Provider, string> = { steam: 'Steam', epic: 'Epic Games', psn: 'PlayStation', xbox: 'Xbox', nintendo: 'Nintendo', quest: 'Meta Quest' };
const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'jamais');

function Account({ provider, link, available, onChange, linked, children }: { provider: Provider; link: LinkInfo | undefined; available: boolean; onChange(): void; /** change à chaque liaison, pour suivre l'import qui démarre */ linked?: number; children: React.ReactNode }) {
  const [job, setJob] = useState<SyncJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const poll = useCallback(async () => {
    const j = await api.sync(provider).catch(() => null);
    setJob(j);
    if (j?.state === 'running') timer.current = setTimeout(() => void poll(), 1000);
    else if (j) { void libraryStore.getState().load(); onChange(); }
  }, [provider, onChange]);
  useEffect(() => { void poll(); return () => clearTimeout(timer.current); }, [poll, link?.label, linked]);

  const resync = async () => {
    setError(null);
    try { setJob(await api.startSync(provider)); timer.current = setTimeout(() => void poll(), 600); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'La synchronisation n’a pas pu démarrer.'); }
  };
  const running = job?.state === 'running';

  return (
    <section className="block account">
      <h3>{NAMES[provider]}</h3>
      {!available ? <p className="note">L’import {NAMES[provider]} n’est pas configuré sur ce serveur.</p> : !link ? children : (
        <>
          <p>Compte relié : <b>{link.label}</b></p>
          <p className="muted">Dernière synchronisation : {when(link.lastSyncAt)}</p>
          {running && <p role="status" aria-live="polite">Import en cours : {job.done} sur {job.total || '…'} jeux.</p>}
          {job?.state === 'done' && <p role="status">Terminé : {job.added} ajoutés, {job.updated} mis à jour{job.pending ? `, ${job.pending} à vérifier` : ''}.</p>}
          {(job?.state === 'error' ? job.error : link.lastError) && <p className="note" role="alert">{job?.state === 'error' ? job.error : link.lastError}</p>}
          {error && <p className="note" role="alert">{error}</p>}
          <div className="pick-actions">
            <button type="button" className="btn" disabled={running} onClick={() => void resync()}>{running ? 'Synchronisation en cours' : 'Resynchroniser'}</button>
            <button type="button" className="btn btn-quiet" disabled={running} onClick={() => { if (confirm(`Délier ${NAMES[provider]} ? Tes jeux, notes et avis restent.`)) void api.unlink(provider).then(onChange); }}>Délier le compte</button>
          </div>
          {link.lastError && provider !== 'steam' && children}
        </>
      )}
    </section>
  );
}

export function Settings() {
  const me = useMe();
  const [links, setLinks] = useState<LinkInfo[] | null>(null);
  const [pending, setPending] = useState(0);
  const [steam, setSteam] = useState('');
  const [epic, setEpic] = useState('');
  const [pasted, setPasted] = useState<Partial<Record<Provider, string>>>({});
  const [nintendoUrl, setNintendoUrl] = useState<string | null>(null);
  const [linked, setLinked] = useState(0);
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState<{ provider: Provider; message: string } | null>(null);

  const refresh = useCallback(() => {
    api.links().then(setLinks).catch(() => setLinks([]));
    api.pending().then((p) => setPending(p.length)).catch(() => {});
  }, []);
  useEffect(refresh, [refresh]);

  const link = async (provider: Provider, run: () => Promise<unknown>) => {
    setBusy(provider);
    setError(null);
    try { await run(); setSteam(''); setEpic(''); setPasted({}); setNintendoUrl(null); setLinked((n) => n + 1); refresh(); }
    catch (err) { setError({ provider, message: err instanceof ApiError ? err.message : 'La liaison a échoué. Réessaie.' }); }
    finally { setBusy(null); }
  };
  const paste = (p: Provider, label: string, placeholder: string) => (
    <>
      <input className="field" value={pasted[p] ?? ''} onChange={(e) => setPasted((v) => ({ ...v, [p]: e.target.value }))} placeholder={placeholder} aria-label={label} autoComplete="off" />
      {error?.provider === p && <p className="note" role="alert">{error.message}</p>}
      <button type="submit" className="btn" disabled={!pasted[p]?.trim() || busy === p}>{busy === p ? `Connexion à ${NAMES[p]}` : `Relier ${NAMES[p]}`}</button>
    </>
  );
  const submit = (p: Provider) => (e: React.FormEvent) => { e.preventDefault(); void link(p, () => api.linkAccount(p, pasted[p] ?? '')); };
  // La page de connexion s'ouvre depuis ici : Ludorr retient de quoi finir la liaison au retour.
  const begin = async (p: Provider, then: (url: string) => void) => {
    setError(null);
    try { then((await api.beginLink(p)).url); }
    catch (err) { setError({ provider: p, message: err instanceof ApiError ? err.message : 'La page de connexion n’a pas pu s’ouvrir. Réessaie.' }); }
  };
  if (!links) return <p className="muted" aria-busy="true">Chargement</p>;
  const of = (p: Provider) => links.find((l) => l.provider === p);

  return (
    <div className="settings">
      {pending > 0 && <a className="note note-link" href="#/a-verifier">{pending} jeux importés attendent ta vérification.</a>}

      <Account provider="steam" link={of('steam')} available={me.features.steam} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void link('steam', () => api.linkSteam(steam)); }}>
          <p>Colle l’adresse de ton profil Steam, ton pseudo personnalisé ou ton SteamID.</p>
          <p className="muted">Ton profil doit être public, « Détails des jeux » compris (Steam, Modifier le profil, Confidentialité).</p>
          <input className="field" value={steam} onChange={(e) => setSteam(e.target.value)} placeholder="https://steamcommunity.com/id/monpseudo" aria-label="Profil Steam" />
          {error?.provider === 'steam' && <p className="note" role="alert">{error.message}</p>}
          <button type="submit" className="btn" disabled={!steam.trim() || busy === 'steam'}>{busy === 'steam' ? 'Lecture de ta bibliothèque' : 'Relier Steam'}</button>
        </form>
      </Account>

      <Account provider="epic" link={of('epic')} available={me.features.epic} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void link('epic', () => api.linkEpic(epic)); }}>
          <ol className="steps">
            <li><a className="link" href={me.epicLoginUrl ?? '#'} target="_blank" rel="noreferrer">Ouvre la page de connexion Epic</a> et connecte-toi.</li>
            <li>La page affiche un texte avec une ligne <code>authorizationCode</code> : copie la valeur entre guillemets.</li>
            <li>Colle-la ici.</li>
          </ol>
          <p className="muted">Epic n’offre pas d’accès officiel : ce parcours est celui des lanceurs libres et peut cesser de fonctionner. Tes jeux déjà importés resteraient.</p>
          <input className="field" value={epic} onChange={(e) => setEpic(e.target.value)} placeholder="Code de 32 caractères" aria-label="Code d’autorisation Epic" autoComplete="off" />
          {error?.provider === 'epic' && <p className="note" role="alert">{error.message}</p>}
          <button type="submit" className="btn" disabled={!epic.trim() || busy === 'epic'}>{busy === 'epic' ? 'Connexion à Epic' : 'Relier Epic'}</button>
        </form>
      </Account>

      <Account provider="psn" link={of('psn')} available={me.features.psn} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={submit('psn')}>
          <ol className="steps">
            <li>Connecte-toi sur <a className="link" href="https://www.playstation.com/" target="_blank" rel="noreferrer">playstation.com</a>.</li>
            <li>Dans le même navigateur, ouvre <a className="link" href="https://ca.account.sony.com/api/v1/ssocookie" target="_blank" rel="noreferrer">la page du jeton</a> : elle affiche une ligne <code>npsso</code>.</li>
            <li>Copie tout le texte de cette page et colle-le ici.</li>
          </ol>
          <p className="muted">Ludorr lit les jeux PS4 et PS5 que tu as lancés, disque ou dématérialisé, avec le temps de jeu ; les jeux PS3 et PS Vita seulement s’ils ont des trophées, sans le temps. Sony n’offre pas d’accès officiel : ce parcours peut cesser de fonctionner, tes jeux déjà importés resteraient. Il faudra relier de nouveau le compte tous les deux mois environ.</p>
          {paste('psn', 'Jeton PlayStation', '{"npsso":"…"}')}
        </form>
      </Account>

      <Account provider="nintendo" link={of('nintendo')} available={me.features.nintendo} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={submit('nintendo')}>
          <ol className="steps">
            <li>{nintendoUrl
              ? <a className="link" href={nintendoUrl} target="_blank" rel="noreferrer">Ouvre la page de connexion Nintendo</a>
              : <button type="button" className="link" onClick={() => void begin('nintendo', setNintendoUrl)}>Prépare la page de connexion Nintendo</button>} et connecte-toi.</li>
            <li>Sur le bouton rouge « Choisir cette personne », ne clique pas : clic droit (appui long sur téléphone), puis « Copier l’adresse du lien ».</li>
            <li>Colle ce lien ici. Il commence par <code>npf</code>.</li>
          </ol>
          <p className="muted">Ludorr lit tous les jeux lancés sur ta Switch et ta Switch 2, cartouches comprises, avec le temps de jeu. Nintendo n’offre pas d’accès officiel : ce parcours est celui de son application mobile et peut cesser de fonctionner, tes jeux déjà importés resteraient.</p>
          {paste('nintendo', 'Lien copié chez Nintendo', 'npf5c38e31cd085304b://auth#session_token_code=…')}
        </form>
      </Account>

      <Account provider="xbox" link={of('xbox')} available={me.features.xbox} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={submit('xbox')}>
          <ol className="steps">
            <li>Ouvre <a className="link" href="https://xbl.io/" target="_blank" rel="noreferrer">xbl.io</a> et connecte-toi avec ton compte Xbox. Le site demande de confirmer un numéro de téléphone.</li>
            <li>Sur <a className="link" href="https://xbl.io/dashboard" target="_blank" rel="noreferrer">ta page de profil</a>, crée une clé (« API Key ») et copie-la.</li>
            <li>Colle-la ici.</li>
          </ol>
          <p className="muted">Microsoft ne donne pas d’accès direct : Ludorr passe par OpenXBL, un service tiers gratuit, qui voit donc tes données Xbox. Il lit les jeux lancés sur tes consoles et sur l’app Xbox du PC, avec le temps de jeu quand le jeu le déclare. Microsoft dit sur quelles machines un jeu existe, pas sur laquelle tu y as joué : Ludorr retient sa console la plus récente, à corriger sur la fiche si besoin.</p>
          {paste('xbox', 'Clé OpenXBL', 'Clé copiée sur xbl.io')}
        </form>
      </Account>

      <Account provider="quest" link={of('quest')} available={me.features.quest} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={submit('quest')}>
          <ol className="steps">
            <li>Sur ordinateur, connecte-toi sur <a className="link" href="https://secure.oculus.com/my/profile/" target="_blank" rel="noreferrer">secure.oculus.com</a>.</li>
            <li>Ouvre les outils du navigateur (F12), onglet « Application » (« Stockage » dans Firefox), puis « Cookies ».</li>
            <li>Copie la valeur du cookie <code>oc_ac_at</code> (elle commence par <code>OC</code>) et colle-la ici.</li>
          </ol>
          <p className="muted">Ludorr lit la liste de tes jeux Quest. Meta ne donne ni le temps de jeu ni ce que tu as lancé : les jeux arrivent comme « jamais joués ». C’est le plus fragile des imports, Meta change souvent sa façon de répondre ; tes jeux déjà importés resteraient.</p>
          {paste('quest', 'Jeton Meta', 'OC…')}
        </form>
      </Account>

      {me.authMode === 'local' && <LocalAccount />}
      {me.logoutHref && <form method="post" action={me.logoutHref}><button className="btn btn-quiet">Se déconnecter</button></form>}
    </div>
  );
}
