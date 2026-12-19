import { useCallback, useEffect, useRef, useState } from 'react';
import { Select } from '@azrodorza/inkrr/react';
import { api, ApiError, type LlmKeyProvider, type LlmKeyState, type McpTokenState } from '../api.ts';
import { accountUrl } from '../auth.ts';
import { locale, msgs, tr } from '../i18n.ts';
import { disablePush, enablePush, pushState, type PushState } from '../push.ts';
import { libraryStore, refreshMe, useMe } from '../state.ts';
import { LocalAccount } from './LocalAccount.tsx';
import type { LinkInfo, Provider, SyncJob } from '../types.ts';

const M = msgs(
  {
    llm: 'Assistant de « À quoi on joue ? »', llmHint: 'Avec une clé d’API, ta phrase est comprise par un modèle de langage plutôt que par mots-clés. Chacun utilise sa propre clé : elle est gardée chiffrée et ne sert qu’à tes demandes. Le modèle ne reçoit que ta phrase et la liste des genres et plateformes, jamais tes jeux.',
    llmUnavailable: 'Ce serveur ne peut pas garder de clé : il lui manque SECRET_KEY.',
    llmProvider: 'Service', llmGroq: 'Groq (gratuit)', llmAnthropic: 'Claude (Anthropic, payant)', llmCustom: 'Autre service compatible OpenAI',
    llmGroqIntro: 'Groq offre une clé gratuite, sans carte bancaire, largement suffisante ici :',
    llmGroq1Before: 'Crée un compte sur ', llmGroq1After: ' (une adresse e-mail ou un compte Google suffit).',
    llmGroq2Before: 'Ouvre la page ', llmGroq2Link: 'API Keys', llmGroq2After: ' et clique sur « Create API Key ».', llmGroq3: 'Donne-lui un nom (« Ludorr » par exemple), copie la clé qui commence par gsk_ et colle-la ci-dessous. Elle n’est montrée qu’une fois.',
    llmAnthropicBefore: 'Crée une clé sur ', llmAnthropicAfter: ' (Settings → API keys). Chaque demande est facturée ; le modèle claude-haiku-5-5 coûte bien moins cher et suffit pour une phrase.',
    llmCustomIntro: 'N’importe quel service qui parle l’API « chat completions » d’OpenAI. Donne son adresse https, le modèle et ta clé.',
    llmKey: 'Clé d’API', llmKeepKey: (hint: string) => `Laisse vide pour garder ta clé ${hint}`, llmModel: 'Modèle', llmModelOptional: (def: string) => `Modèle (facultatif, ${def} par défaut)`, llmBaseUrl: 'Adresse du service',
    llmSave: 'Vérifier et enregistrer', llmChecking: 'Vérification…', llmReplace: 'Changer de clé', llmCancel: 'Annuler', llmDelete: 'Supprimer la clé', llmConfirmDelete: 'Supprimer ta clé ? Tes phrases seront de nouveau comprises par mots-clés.',
    llmInPlace: (service: string, hint: string) => `Clé en place : ${service} ${hint}`, llmWithModel: (model: string) => `, modèle ${model}`, llmFailed: 'Ça n’a pas marché. Réessaie.',
    mcp: 'Assistant (serveur MCP)', mcpHint: 'Branche un assistant comme Claude sur ta bibliothèque : il peut la consulter, noter un jeu, en ajouter, régler un temps de jeu. Le jeton ne donne accès qu’à tes jeux.',
    mcpAddress: 'Adresse du serveur', mcpCreate: 'Créer un jeton', mcpRenew: 'Refaire le jeton', mcpDelete: 'Supprimer le jeton', mcpCopy: 'Copier', mcpCopied: 'Copié',
    mcpOnce: 'Copie ce jeton maintenant : il ne sera plus affiché. Garde-le pour toi, il vaut un mot de passe.', mcpToken: 'Ton jeton', mcpCommand: 'Pour Claude Code, lance cette commande :',
    mcpNever: 'Jeton en place, jamais utilisé.', mcpUsed: (when: string) => `Jeton en place, utilisé pour la dernière fois le ${when}.`, mcpRenewWarn: 'Refaire le jeton coupe l’accès de l’assistant qui utilise l’ancien.', mcpFailed: 'Ça n’a pas marché. Réessaie.',
    alerts: 'Alertes sur cet appareil', alertsHint: 'Un vote lancé par un pote, ton bilan de l’année : l’alerte arrive même quand Ludorr est fermé.',
    alertsOn: 'Activer les alertes', alertsOff: 'Désactiver les alertes', alertsActive: 'Les alertes sont activées sur cet appareil.',
    alertsDenied: 'Les alertes sont bloquées pour Ludorr dans les réglages de cet appareil ou du navigateur. Autorise-les là-bas, puis reviens ici.',
    alertsUnsupported: 'Cet appareil ne les propose pas ici. Sur iPhone et iPad, ajoute d’abord Ludorr à l’écran d’accueil (bouton Partager de Safari), puis ouvre-le depuis son icône.',
    alertsFailed: 'L’activation n’a pas marché. Réessaie.',
    never: 'jamais', loading: 'Chargement', logout: 'Se déconnecter', account: 'Mon compte',
    syncFailed: 'La synchronisation n’a pas pu démarrer.',
    linkFailed: 'La liaison a échoué. Réessaie.',
    loginPageFailed: 'La page de connexion n’a pas pu s’ouvrir. Réessaie.',
    notConfigured: (name: string) => `L’import ${name} n’est pas configuré sur ce serveur.`,
    linkedAccount: 'Compte relié : ',
    lastSync: (date: string) => `Dernière synchronisation : ${date}`,
    importing: (done: number, total: number | string) => `Import en cours : ${done} sur ${total} jeux.`,
    finished: (added: number, updated: number, pending: number) => `Terminé : ${added} ajoutés, ${updated} mis à jour${pending ? `, ${pending} à vérifier` : ''}.`,
    syncing: 'Synchronisation en cours', resync: 'Resynchroniser', unlink: 'Délier le compte',
    confirmUnlink: (name: string) => `Délier ${name} ? Tes jeux, notes et avis restent.`,
    connecting: (name: string) => `Connexion à ${name}`, linkTo: (name: string) => `Relier ${name}`,
    pendingNote: (count: number) => `${count} jeux importés attendent ta vérification.`,
    pasteHere: 'Colle-la ici.', andSignIn: ' et connecte-toi.',

    steamLead: 'Colle l’adresse de ton profil Steam, ton pseudo personnalisé ou ton SteamID.',
    steamPrivacy: 'Ton profil doit être public, « Détails des jeux » compris (Steam, Modifier le profil, Confidentialité).',
    steamPlaceholder: 'https://steamcommunity.com/id/monpseudo', steamLabel: 'Profil Steam', steamReading: 'Lecture de ta bibliothèque',

    epicOpen: 'Ouvre la page de connexion Epic',
    epicCodeBefore: 'La page affiche un texte avec une ligne ', epicCodeAfter: ' : copie la valeur entre guillemets.',
    epicNote: 'Epic n’offre pas d’accès officiel : ce parcours est celui des lanceurs libres et peut cesser de fonctionner. Tes jeux déjà importés resteraient.',
    epicPlaceholder: 'Code de 32 caractères', epicLabel: 'Code d’autorisation Epic',

    psnSignInBefore: 'Connecte-toi sur ', psnSignInAfter: '.',
    psnTokenBefore: 'Dans le même navigateur, ouvre ', psnTokenLink: 'la page du jeton', psnTokenMid: ' : elle affiche une ligne ', psnTokenAfter: '.',
    psnCopy: 'Copie tout le texte de cette page et colle-le ici.',
    psnNote: 'Ludorr lit les jeux PS4 et PS5 que tu as lancés, disque ou dématérialisé, avec le temps de jeu ; les jeux PS3 et PS Vita seulement s’ils ont des trophées, sans le temps. Sony n’offre pas d’accès officiel : ce parcours peut cesser de fonctionner, tes jeux déjà importés resteraient. Il faudra relier de nouveau le compte tous les deux mois environ.',
    psnLabel: 'Jeton PlayStation',

    nintendoOpen: 'Ouvre la page de connexion Nintendo', nintendoPrepare: 'Prépare la page de connexion Nintendo',
    nintendoCopy: 'Sur le bouton rouge « Choisir cette personne », ne clique pas : clic droit (appui long sur téléphone), puis « Copier l’adresse du lien ».',
    nintendoPasteBefore: 'Colle ce lien ici. Il commence par ', nintendoPasteAfter: '.',
    nintendoNote: 'Ludorr lit tous les jeux lancés sur ta Switch et ta Switch 2, cartouches comprises, avec le temps de jeu. Nintendo n’offre pas d’accès officiel : ce parcours est celui de son application mobile et peut cesser de fonctionner, tes jeux déjà importés resteraient.',
    nintendoLabel: 'Lien copié chez Nintendo',

    xboxOpenBefore: 'Ouvre ', xboxOpenAfter: ' et connecte-toi avec ton compte Xbox. Le site demande de confirmer un numéro de téléphone.',
    xboxKeyBefore: 'Sur ', xboxKeyLink: 'ta page de profil', xboxKeyAfter: ', crée une clé (« API Key ») et copie-la.',
    xboxNote: 'Microsoft ne donne pas d’accès direct : Ludorr passe par OpenXBL, un service tiers gratuit, qui voit donc tes données Xbox. Il lit les jeux lancés sur tes consoles et sur l’app Xbox du PC, avec le temps de jeu quand le jeu le déclare. Microsoft dit sur quelles machines un jeu existe, pas sur laquelle tu y as joué : Ludorr retient sa console la plus récente, à corriger sur la fiche si besoin.',
    xboxLabel: 'Clé OpenXBL', xboxPlaceholder: 'Clé copiée sur xbl.io',

    questSignInBefore: 'Sur ordinateur, connecte-toi sur ', questSignInAfter: '.',
    questTools: 'Ouvre les outils du navigateur (F12), onglet « Application » (« Stockage » dans Firefox), puis « Cookies ».',
    questCookieBefore: 'Copie la valeur du cookie ', questCookieMid: ' (elle commence par ', questCookieAfter: ') et colle-la ici.',
    questNote: 'Ludorr lit la liste de tes jeux Quest. Meta ne donne ni le temps de jeu ni ce que tu as lancé : les jeux arrivent comme « jamais joués ». C’est le plus fragile des imports, Meta change souvent sa façon de répondre ; tes jeux déjà importés resteraient.',
    questLabel: 'Jeton Meta',
  },
  {
    llm: '“What are we playing?” assistant', llmHint: 'With an API key, your sentence is read by a language model instead of keywords. Everyone uses their own key: it is stored encrypted and only serves your own requests. The model only receives your sentence and the list of genres and platforms, never your games.',
    llmUnavailable: 'This server cannot keep a key: SECRET_KEY is missing.',
    llmProvider: 'Service', llmGroq: 'Groq (free)', llmAnthropic: 'Claude (Anthropic, paid)', llmCustom: 'Another OpenAI-compatible service',
    llmGroqIntro: 'Groq gives a free key, with no credit card, which is plenty here:',
    llmGroq1Before: 'Create an account on ', llmGroq1After: ' (an email address or a Google account is enough).',
    llmGroq2Before: 'Open the ', llmGroq2Link: 'API Keys', llmGroq2After: ' page and click “Create API Key”.', llmGroq3: 'Give it a name (“Ludorr” for instance), copy the key starting with gsk_ and paste it below. It is only shown once.',
    llmAnthropicBefore: 'Create a key on ', llmAnthropicAfter: ' (Settings → API keys). Every request is billed; the claude-haiku-5-5 model is far cheaper and enough for one sentence.',
    llmCustomIntro: 'Any service that speaks the OpenAI “chat completions” API. Give its https address, the model and your key.',
    llmKey: 'API key', llmKeepKey: (hint) => `Leave empty to keep your key ${hint}`, llmModel: 'Model', llmModelOptional: (def) => `Model (optional, ${def} by default)`, llmBaseUrl: 'Service address',
    llmSave: 'Check and save', llmChecking: 'Checking…', llmReplace: 'Change the key', llmCancel: 'Cancel', llmDelete: 'Delete the key', llmConfirmDelete: 'Delete your key? Your sentences will be read by keywords again.',
    llmInPlace: (service, hint) => `Key in place: ${service} ${hint}`, llmWithModel: (model) => `, model ${model}`, llmFailed: 'That did not work. Try again.',
    mcp: 'Assistant (MCP server)', mcpHint: 'Plug an assistant such as Claude into your library: it can look things up, score a game, add one, set a playtime. The token only gives access to your own games.',
    mcpAddress: 'Server address', mcpCreate: 'Create a token', mcpRenew: 'Make a new token', mcpDelete: 'Delete the token', mcpCopy: 'Copy', mcpCopied: 'Copied',
    mcpOnce: 'Copy this token now: it will not be shown again. Keep it to yourself, it is as good as a password.', mcpToken: 'Your token', mcpCommand: 'For Claude Code, run this command:',
    mcpNever: 'Token in place, never used.', mcpUsed: (when) => `Token in place, last used on ${when}.`, mcpRenewWarn: 'Making a new token cuts off the assistant using the old one.', mcpFailed: 'That did not work. Try again.',
    alerts: 'Alerts on this device', alertsHint: 'A vote started by a friend, your year in review: the alert arrives even when Ludorr is closed.',
    alertsOn: 'Turn alerts on', alertsOff: 'Turn alerts off', alertsActive: 'Alerts are on for this device.',
    alertsDenied: 'Alerts are blocked for Ludorr in this device’s or browser’s settings. Allow them there, then come back.',
    alertsUnsupported: 'This device doesn’t offer them here. On iPhone and iPad, first add Ludorr to the home screen (Safari’s Share button), then open it from its icon.',
    alertsFailed: 'Turning alerts on didn’t work. Try again.',
    never: 'never', loading: 'Loading', logout: 'Sign out', account: 'My account',
    syncFailed: 'The sync could not start.',
    linkFailed: 'Linking failed. Try again.',
    loginPageFailed: 'The sign-in page could not be opened. Try again.',
    notConfigured: (name) => `${name} import is not set up on this server.`,
    linkedAccount: 'Linked account: ',
    lastSync: (date) => `Last sync: ${date}`,
    importing: (done, total) => `Importing: ${done} of ${total} games.`,
    finished: (added, updated, pending) => `Done: ${added} added, ${updated} updated${pending ? `, ${pending} to check` : ''}.`,
    syncing: 'Syncing', resync: 'Sync again', unlink: 'Unlink account',
    confirmUnlink: (name) => `Unlink ${name}? Your games, scores and reviews stay.`,
    connecting: (name) => `Connecting to ${name}`, linkTo: (name) => `Link ${name}`,
    pendingNote: (count) => (count === 1 ? '1 imported game is waiting for you to check it.' : `${count} imported games are waiting for you to check them.`),
    pasteHere: 'Paste it here.', andSignIn: ' and sign in.',

    steamLead: 'Paste your Steam profile address, your custom URL name or your SteamID.',
    steamPrivacy: 'Your profile must be public, including “Game details” (Steam, Edit Profile, Privacy Settings).',
    steamPlaceholder: 'https://steamcommunity.com/id/myusername', steamLabel: 'Steam profile', steamReading: 'Reading your library',

    epicOpen: 'Open the Epic sign-in page',
    epicCodeBefore: 'The page shows some text with an ', epicCodeAfter: ' line: copy the value between the quotation marks.',
    epicNote: 'Epic offers no official access: this is the route open-source launchers use, and it may stop working. Your games already imported would stay.',
    epicPlaceholder: '32-character code', epicLabel: 'Epic authorization code',

    psnSignInBefore: 'Sign in on ', psnSignInAfter: '.',
    psnTokenBefore: 'In the same browser, open ', psnTokenLink: 'the token page', psnTokenMid: ': it shows an ', psnTokenAfter: ' line.',
    psnCopy: 'Copy all the text on that page and paste it here.',
    psnNote: 'Ludorr reads the PS4 and PS5 games you have launched, disc or digital, with playtime; PS3 and PS Vita games only if they have trophies, without playtime. Sony offers no official access: this route may stop working, and your games already imported would stay. You’ll need to link the account again about every two months.',
    psnLabel: 'PlayStation token',

    nintendoOpen: 'Open the Nintendo sign-in page', nintendoPrepare: 'Prepare the Nintendo sign-in page',
    nintendoCopy: 'Don’t click the red “Select this person” button: right-click it (long press on a phone), then “Copy link address”.',
    nintendoPasteBefore: 'Paste that link here. It starts with ', nintendoPasteAfter: '.',
    nintendoNote: 'Ludorr reads every game launched on your Switch and Switch 2, cartridges included, with playtime. Nintendo offers no official access: this is the route its mobile app uses, and it may stop working; your games already imported would stay.',
    nintendoLabel: 'Link copied from Nintendo',

    xboxOpenBefore: 'Open ', xboxOpenAfter: ' and sign in with your Xbox account. The site asks you to confirm a phone number.',
    xboxKeyBefore: 'On ', xboxKeyLink: 'your profile page', xboxKeyAfter: ', create a key (“API Key”) and copy it.',
    xboxNote: 'Microsoft gives no direct access: Ludorr goes through OpenXBL, a free third-party service, which therefore sees your Xbox data. It reads the games launched on your consoles and in the Xbox app on PC, with playtime when the game reports it. Microsoft says which machines a game exists on, not which one you played it on: Ludorr keeps its most recent console, which you can correct on the game’s page if needed.',
    xboxLabel: 'OpenXBL key', xboxPlaceholder: 'Key copied from xbl.io',

    questSignInBefore: 'On a computer, sign in on ', questSignInAfter: '.',
    questTools: 'Open the browser’s developer tools (F12), “Application” tab (“Storage” in Firefox), then “Cookies”.',
    questCookieBefore: 'Copy the value of the ', questCookieMid: ' cookie (it starts with ', questCookieAfter: ') and paste it here.',
    questNote: 'Ludorr reads the list of your Quest games. Meta gives neither playtime nor what you have launched: games arrive as “never played”. This is the most fragile import, as Meta often changes how it responds; your games already imported would stay.',
    questLabel: 'Meta token',
  },
);

const NAMES: Record<Provider, string> = { steam: 'Steam', epic: 'Epic Games', psn: 'PlayStation', xbox: 'Xbox', nintendo: 'Nintendo', quest: 'Meta Quest' };
const when = (ms: number | null, never: string) => (ms ? new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : never);

function Account({ provider, link, available, onChange, linked, children }: { provider: Provider; link: LinkInfo | undefined; available: boolean; onChange(): void; /** change à chaque liaison, pour suivre l'import qui démarre */ linked?: number; children: React.ReactNode }) {
  const t = tr(M);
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
    catch (err) { setError(err instanceof ApiError ? err.message : t.syncFailed); }
  };
  const running = job?.state === 'running';

  return (
    <section className="surface-block account">
      <h3>{NAMES[provider]}</h3>
      {!available ? <p className="note">{t.notConfigured(NAMES[provider])}</p> : !link ? children : (
        <>
          <p>{t.linkedAccount}<b>{link.label}</b></p>
          <p className="muted">{t.lastSync(when(link.lastSyncAt, t.never))}</p>
          {running && <p role="status" aria-live="polite">{t.importing(job.done, job.total || '…')}</p>}
          {job?.state === 'done' && <p role="status">{t.finished(job.added, job.updated, job.pending)}</p>}
          {(job?.state === 'error' ? job.error : link.lastError) && <p className="note" role="alert">{job?.state === 'error' ? job.error : link.lastError}</p>}
          {error && <p className="note" role="alert">{error}</p>}
          <div className="pick-actions">
            <button type="button" className="btn" disabled={running} onClick={() => void resync()}>{running ? t.syncing : t.resync}</button>
            <button type="button" className="btn btn-quiet" disabled={running} onClick={() => { if (confirm(t.confirmUnlink(NAMES[provider]))) void api.unlink(provider).then(onChange); }}>{t.unlink}</button>
          </div>
          {link.lastError && provider !== 'steam' && children}
        </>
      )}
    </section>
  );
}

export function Settings() {
  const t = tr(M);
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
    catch (err) { setError({ provider, message: err instanceof ApiError ? err.message : t.linkFailed }); }
    finally { setBusy(null); }
  };
  const paste = (p: Provider, label: string, placeholder: string) => (
    <>
      <input className="field" value={pasted[p] ?? ''} onChange={(e) => setPasted((v) => ({ ...v, [p]: e.target.value }))} placeholder={placeholder} aria-label={label} autoComplete="off" />
      {error?.provider === p && <p className="note" role="alert">{error.message}</p>}
      <button type="submit" className="btn" disabled={!pasted[p]?.trim() || busy === p}>{busy === p ? t.connecting(NAMES[p]) : t.linkTo(NAMES[p])}</button>
    </>
  );
  const submit = (p: Provider) => (e: React.FormEvent) => { e.preventDefault(); void link(p, () => api.linkAccount(p, pasted[p] ?? '')); };
  // La page de connexion s'ouvre depuis ici : Ludorr retient de quoi finir la liaison au retour.
  const begin = async (p: Provider, then: (url: string) => void) => {
    setError(null);
    try { then((await api.beginLink(p)).url); }
    catch (err) { setError({ provider: p, message: err instanceof ApiError ? err.message : t.loginPageFailed }); }
  };
  if (!links) return <p className="muted" aria-busy="true">{t.loading}</p>;
  const of = (p: Provider) => links.find((l) => l.provider === p);

  return (
    <div className="settings">
      <PushSetting />

      {pending > 0 && <a className="note note-link" href="#/a-verifier">{t.pendingNote(pending)}</a>}

      <Account provider="steam" link={of('steam')} available={me.features.steam} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void link('steam', () => api.linkSteam(steam)); }}>
          <p>{t.steamLead}</p>
          <p className="muted">{t.steamPrivacy}</p>
          <input className="field" value={steam} onChange={(e) => setSteam(e.target.value)} placeholder={t.steamPlaceholder} aria-label={t.steamLabel} />
          {error?.provider === 'steam' && <p className="note" role="alert">{error.message}</p>}
          <button type="submit" className="btn" disabled={!steam.trim() || busy === 'steam'}>{busy === 'steam' ? t.steamReading : t.linkTo('Steam')}</button>
        </form>
      </Account>

      <Account provider="epic" link={of('epic')} available={me.features.epic} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void link('epic', () => api.linkEpic(epic)); }}>
          <ol className="steps">
            <li><a className="link" href={me.epicLoginUrl ?? '#'} target="_blank" rel="noreferrer">{t.epicOpen}</a>{t.andSignIn}</li>
            <li>{t.epicCodeBefore}<code>authorizationCode</code>{t.epicCodeAfter}</li>
            <li>{t.pasteHere}</li>
          </ol>
          <p className="muted">{t.epicNote}</p>
          <input className="field" value={epic} onChange={(e) => setEpic(e.target.value)} placeholder={t.epicPlaceholder} aria-label={t.epicLabel} autoComplete="off" />
          {error?.provider === 'epic' && <p className="note" role="alert">{error.message}</p>}
          <button type="submit" className="btn" disabled={!epic.trim() || busy === 'epic'}>{busy === 'epic' ? t.connecting('Epic') : t.linkTo('Epic')}</button>
        </form>
      </Account>

      <Account provider="psn" link={of('psn')} available={me.features.psn} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={submit('psn')}>
          <ol className="steps">
            <li>{t.psnSignInBefore}<a className="link" href="https://www.playstation.com/" target="_blank" rel="noreferrer">playstation.com</a>{t.psnSignInAfter}</li>
            <li>{t.psnTokenBefore}<a className="link" href="https://ca.account.sony.com/api/v1/ssocookie" target="_blank" rel="noreferrer">{t.psnTokenLink}</a>{t.psnTokenMid}<code>npsso</code>{t.psnTokenAfter}</li>
            <li>{t.psnCopy}</li>
          </ol>
          <p className="muted">{t.psnNote}</p>
          {paste('psn', t.psnLabel, '{"npsso":"…"}')}
        </form>
      </Account>

      <Account provider="nintendo" link={of('nintendo')} available={me.features.nintendo} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={submit('nintendo')}>
          <ol className="steps">
            <li>{nintendoUrl
              ? <a className="link" href={nintendoUrl} target="_blank" rel="noreferrer">{t.nintendoOpen}</a>
              : <button type="button" className="link" onClick={() => void begin('nintendo', setNintendoUrl)}>{t.nintendoPrepare}</button>}{t.andSignIn}</li>
            <li>{t.nintendoCopy}</li>
            <li>{t.nintendoPasteBefore}<code>npf</code>{t.nintendoPasteAfter}</li>
          </ol>
          <p className="muted">{t.nintendoNote}</p>
          {paste('nintendo', t.nintendoLabel, 'npf5c38e31cd085304b://auth#session_token_code=…')}
        </form>
      </Account>

      <Account provider="xbox" link={of('xbox')} available={me.features.xbox} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={submit('xbox')}>
          <ol className="steps">
            <li>{t.xboxOpenBefore}<a className="link" href="https://xbl.io/" target="_blank" rel="noreferrer">xbl.io</a>{t.xboxOpenAfter}</li>
            <li>{t.xboxKeyBefore}<a className="link" href="https://xbl.io/dashboard" target="_blank" rel="noreferrer">{t.xboxKeyLink}</a>{t.xboxKeyAfter}</li>
            <li>{t.pasteHere}</li>
          </ol>
          <p className="muted">{t.xboxNote}</p>
          {paste('xbox', t.xboxLabel, t.xboxPlaceholder)}
        </form>
      </Account>

      <Account provider="quest" link={of('quest')} available={me.features.quest} onChange={refresh} linked={linked}>
        <form className="stack" onSubmit={submit('quest')}>
          <ol className="steps">
            <li>{t.questSignInBefore}<a className="link" href="https://secure.oculus.com/my/profile/" target="_blank" rel="noreferrer">secure.oculus.com</a>{t.questSignInAfter}</li>
            <li>{t.questTools}</li>
            <li>{t.questCookieBefore}<code>oc_ac_at</code>{t.questCookieMid}<code>OC</code>{t.questCookieAfter}</li>
          </ol>
          <p className="muted">{t.questNote}</p>
          {paste('quest', t.questLabel, 'OC…')}
        </form>
      </Account>

      <LlmKeySetting />
      <McpSetting />

      {me.authMode === 'local' && <LocalAccount />}
      {me.accountHref && <a className="btn btn-quiet" href={accountUrl(me.accountHref, location)}>{t.account}</a>}
      {me.logoutHref && <form method="post" action={me.logoutHref}><button className="btn btn-quiet">{t.logout}</button></form>}
    </div>
  );
}

/** Alertes du téléphone ou de l'ordinateur : un réglage par appareil. */
function PushSetting() {
  const t = tr(M);
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { pushState().then(setState).catch(() => setState('unsupported')); }, []);
  const run = (action: () => Promise<PushState>) => {
    setBusy(true);
    setFailed(false);
    action().then(setState).catch(() => setFailed(true)).finally(() => setBusy(false));
  };
  return (
    <section className="surface-block account">
      <h3>{t.alerts}</h3>
      <p className="muted">{t.alertsHint}</p>
      {state === 'unsupported' && <p className="note">{t.alertsUnsupported}</p>}
      {state === 'denied' && <p className="note">{t.alertsDenied}</p>}
      {state === 'on' && <p role="status">{t.alertsActive}</p>}
      {state === 'off' && <button type="button" className="btn" disabled={busy} onClick={() => run(enablePush)}>{t.alertsOn}</button>}
      {state === 'on' && <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(disablePush)}>{t.alertsOff}</button>}
      {failed && <p className="note" role="alert">{t.alertsFailed}</p>}
    </section>
  );
}

const LLM_DEFAULTS = { groq: 'openai/gpt-oss-20b', anthropic: 'claude-opus-5-5' } as const;

/** The member's own key for the model that reads "What are we playing?". Never shown again once saved. */
function LlmKeySetting() {
  const t = tr(M);
  const [state, setState] = useState<LlmKeyState | null>(null);
  const [editing, setEditing] = useState(false);
  const [provider, setProvider] = useState<LlmKeyProvider>('groq');
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.llmKey().then(setState).catch(() => {}); }, []);
  if (!state) return null;
  const names: Record<LlmKeyProvider, string> = { groq: 'Groq', anthropic: 'Claude', custom: state.baseUrl ?? t.llmCustom };
  const run = (action: () => Promise<LlmKeyState>) => {
    setBusy(true);
    setError(null);
    action().then((s) => { setState(s); setEditing(false); setKey(''); setModel(''); setBaseUrl(''); refreshMe(); })
      .catch((err) => setError(err instanceof ApiError ? err.message : t.llmFailed)).finally(() => setBusy(false));
  };
  // A pasted key says where it comes from: follow it rather than refuse it.
  const typeKey = (v: string) => { setKey(v); if (v.trim().startsWith('gsk_')) setProvider('groq'); else if (v.trim().startsWith('sk-ant-')) setProvider('anthropic'); };
  // Same service as the key in place: it can be kept, to change only the model.
  const keeps = state.exists && provider === state.provider;
  const out = (href: string, label: string) => <a className="link" href={href} target="_blank" rel="noreferrer">{label}</a>;
  return (
    <section className="surface-block account">
      <h3>{t.llm}</h3>
      <p className="muted">{t.llmHint}</p>
      {!state.available ? <p className="note">{t.llmUnavailable}</p> : state.exists && !editing ? (
        <>
          <p>{t.llmInPlace(names[state.provider ?? 'custom'], state.hint ?? '')}{state.model ? t.llmWithModel(state.model) : ''}</p>
          <div className="pick-actions">
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => { setEditing(true); setProvider(state.provider ?? 'groq'); setModel(state.model ?? ''); setBaseUrl(state.baseUrl ?? ''); }}>{t.llmReplace}</button>
            <button type="button" className="link danger" disabled={busy} onClick={() => { if (confirm(t.llmConfirmDelete)) run(api.deleteLlmKey); }}>{t.llmDelete}</button>
          </div>
        </>
      ) : (
        <form className="stack account-form" onSubmit={(e) => { e.preventDefault(); run(() => api.saveLlmKey({ provider, key: key.trim() || undefined, model: model.trim() || undefined, baseUrl: provider === 'custom' ? baseUrl.trim() : undefined })); }}>
          <label className="stack">{t.llmProvider}
            <Select value={provider} onChange={(v) => setProvider(v as LlmKeyProvider)}
              options={[{ value: 'groq', label: t.llmGroq }, { value: 'anthropic', label: t.llmAnthropic }, { value: 'custom', label: t.llmCustom }]} />
          </label>
          {provider === 'groq' && (
            <>
              <p>{t.llmGroqIntro}</p>
              <ol className="steps">
                <li>{t.llmGroq1Before}{out('https://console.groq.com', 'console.groq.com')}{t.llmGroq1After}</li>
                <li>{t.llmGroq2Before}{out('https://console.groq.com/keys', t.llmGroq2Link)}{t.llmGroq2After}</li>
                <li>{t.llmGroq3}</li>
              </ol>
            </>
          )}
          {provider === 'anthropic' && <p>{t.llmAnthropicBefore}{out('https://platform.claude.com/settings/keys', 'platform.claude.com')}{t.llmAnthropicAfter}</p>}
          {provider === 'custom' && (
            <>
              <p>{t.llmCustomIntro}</p>
              <input className="field" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" aria-label={t.llmBaseUrl} autoComplete="off" required />
            </>
          )}
          <input className="field" type="password" value={key} onChange={(e) => typeKey(e.target.value)} placeholder={keeps ? t.llmKeepKey(state.hint ?? '') : provider === 'groq' ? 'gsk_…' : provider === 'anthropic' ? 'sk-ant-…' : t.llmKey} aria-label={t.llmKey} autoComplete="off" required={!keeps} />
          <input className="field" value={model} onChange={(e) => setModel(e.target.value)} placeholder={provider === 'custom' ? t.llmModel : t.llmModelOptional(LLM_DEFAULTS[provider])} aria-label={t.llmModel} autoComplete="off" required={provider === 'custom'} />
          {error && <p className="note" role="alert">{error}</p>}
          <div className="pick-actions">
            <button type="submit" className="btn" disabled={busy || (!keeps && !key.trim())}>{busy ? t.llmChecking : t.llmSave}</button>
            {state.exists && <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => { setEditing(false); setError(null); }}>{t.llmCancel}</button>}
          </div>
        </form>
      )}
    </section>
  );
}

/** Jeton personnel du serveur MCP : montré une seule fois, à sa création. */
function McpSetting() {
  const t = tr(M);
  const [state, setState] = useState<McpTokenState | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { api.mcpToken().then(setState).catch(() => {}); }, []);
  const run = (action: () => Promise<McpTokenState & { token?: string }>) => {
    setBusy(true);
    setFailed(false);
    action().then((s) => { setState(s); setToken(s.token ?? null); setCopied(null); }).catch(() => setFailed(true)).finally(() => setBusy(false));
  };
  const copy = (what: string, value: string) => { void navigator.clipboard?.writeText(value).then(() => setCopied(what)).catch(() => {}); };
  const address = `${location.origin}/mcp`;
  const command = token ? `claude mcp add --transport http ludorr ${address} --header "Authorization: Bearer ${token}"` : '';
  const line = (what: string, label: string, value: string) => (
    <label className="stack">
      <span className="muted">{label}</span>
      <span className="account-link">
        <input className="field" readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn btn-quiet" onClick={() => copy(what, value)}>{copied === what ? t.mcpCopied : t.mcpCopy}</button>
      </span>
    </label>
  );
  if (!state) return null;
  return (
    <section className="surface-block account">
      <h3>{t.mcp}</h3>
      <p className="muted">{t.mcpHint}</p>
      {line('address', t.mcpAddress, address)}
      {token && (
        <>
          <p className="note" role="status">{t.mcpOnce}</p>
          {line('token', t.mcpToken, token)}
          {line('command', t.mcpCommand, command)}
        </>
      )}
      {state.exists && !token && <p>{state.lastUsedAt ? t.mcpUsed(new Date(state.lastUsedAt).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })) : t.mcpNever}</p>}
      {state.exists && !token && <p className="muted">{t.mcpRenewWarn}</p>}
      <div className="chips">
        <button type="button" className={state.exists ? 'btn btn-quiet' : 'btn'} disabled={busy} onClick={() => run(api.createMcpToken)}>{state.exists ? t.mcpRenew : t.mcpCreate}</button>
        {state.exists && <button type="button" className="link danger" disabled={busy} onClick={() => run(api.deleteMcpToken)}>{t.mcpDelete}</button>}
      </div>
      {failed && <p className="note" role="alert">{t.mcpFailed}</p>}
    </section>
  );
}
