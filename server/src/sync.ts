// Import des bibliothèques (Steam, Epic, comptes de console) : fiches, titres « à vérifier », exclusions, tâches de fond.
import { langOf, m, pack, unpack, type Msg } from './i18n.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { Context, Hono } from 'hono';
import { body, fail, type Ctx } from './app.ts';
import { AccountAuthError, AccountUnavailableError, type AccountSource } from './accounts.ts';
import { viewerOf } from './auth.ts';
import { decrypt, encrypt } from './crypto.ts';
import { cleanTitle, EpicAuthError, EpicUnavailableError, normalizeTitle, parseEpicCode } from './epic.ts';
import { gameById, upsertGame } from './games.ts';
import { IgdbUnavailableError } from './igdb.ts';
import { addOwnership, ensureEntry, entryFor } from './library.ts';
import { autoProgress } from './autoprogress.ts';
import { SteamNotFoundError, SteamProfilePrivateError, SteamUnavailableError } from './steam.ts';
import { PROVIDERS, type EpicSession, type IgdbGame, type LinkInfo, type Pending, type PlatformId, type Provider, type SteamGame, type SyncJob } from './types.ts';

/** `platform` : la machine du jeu quand la source en couvre plusieurs ; sinon la source elle-même (Steam, Epic). */
export type ImportItem = { externalId: string; title: string; match: IgdbGame | null; candidates: IgdbGame[]; platform?: PlatformId; playtimeMinutes?: number | null; lastPlayedAt?: number | null; /** le service dit que le membre y a joué */ played?: boolean };
type Deps = Pick<Ctx, 'db' | 'now'>;
export type LinkRow = { user_id: number; provider: Provider; account_id: string; label: string; secret: string | null; last_sync_at: number | null; last_error: string | null };

const isProvider = (v: unknown): v is Provider => PROVIDERS.includes(v as Provider);
const strip = ({ platformHints: _hints, ...game }: IgdbGame) => game;

export function linkOf(db: DatabaseSync, userId: number, provider: Provider): LinkRow | null {
  return (db.prepare('SELECT * FROM links WHERE user_id = ? AND provider = ?').get(userId, provider) as unknown as LinkRow | undefined) ?? null;
}
export function saveLink(db: DatabaseSync, userId: number, provider: Provider, accountId: string, label: string, secret: string | null = null): void {
  db.prepare('INSERT INTO links (user_id, provider, account_id, label, secret) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, provider) DO UPDATE SET account_id = excluded.account_id, label = excluded.label, secret = excluded.secret, last_error = NULL')
    .run(userId, provider, accountId, label, secret);
}

export function exclude(db: DatabaseSync, userId: number, source: string, externalId: string): void {
  db.prepare('INSERT OR IGNORE INTO exclusions (user_id, source, external_id) VALUES (?, ?, ?)').run(userId, source, externalId);
}
export function excludedIds(db: DatabaseSync, userId: number, source: Provider): Set<string> {
  return new Set((db.prepare('SELECT external_id FROM exclusions WHERE user_id = ? AND source = ?').all(userId, source) as { external_id: string }[]).map((r) => r.external_id));
}
/** Ce que le membre a déjà de cette source : identifiant externe → identifiant de la possession. */
export function ownedIds(db: DatabaseSync, userId: number, source: Provider): Map<string, number> {
  const rows = db.prepare('SELECT o.id, o.external_id FROM ownerships o JOIN entries e ON e.id = o.entry_id WHERE e.user_id = ? AND o.source = ? AND o.external_id IS NOT NULL').all(userId, source) as { id: number; external_id: string }[];
  return new Map(rows.map((r) => [r.external_id, r.id]));
}

/** Les identifiants supplémentaires déjà rattachés à une fiche du membre. */
export function aliasIds(db: DatabaseSync, userId: number, source: Provider): Set<string> {
  return new Set((db.prepare('SELECT external_id FROM import_aliases WHERE user_id = ? AND source = ?').all(userId, source) as { external_id: string }[]).map((r) => r.external_id));
}

/**
 * Cœur commun à Steam et Epic. Un titre reconnu devient une fiche (ou une plateforme de plus sur une fiche
 * existante) ; un titre non reconnu attend dans « À vérifier ». Ne touche jamais aux notes ni aux avis.
 */
export function importOwned({ db, now }: Deps, userId: number, source: Provider, items: ImportItem[]): { added: number; updated: number; pending: number } {
  const out = { added: 0, updated: 0, pending: 0 };
  const t = now();
  for (const it of items) {
    const platform = it.platform ?? (source as PlatformId);
    if (it.match) {
      const gameId = upsertGame(db, strip(it.match), t);
      const { id } = ensureEntry(db, userId, gameId, t);
      // La source connaît parfois un même jeu sous deux identifiants : le second s'ajoute à la fiche sans remplacer le premier.
      const other = db.prepare('SELECT id FROM ownerships WHERE entry_id = ? AND platform = ? AND source = ? AND external_id IS NOT NULL AND external_id != ?').get(id, platform, source, it.externalId) as { id: number } | undefined;
      if (other) {
        db.prepare('INSERT OR IGNORE INTO import_aliases (user_id, source, external_id, entry_id) VALUES (?, ?, ?, ?)').run(userId, source, it.externalId, id);
        db.prepare('UPDATE ownerships SET playtime_minutes = MAX(COALESCE(playtime_minutes, 0), ?), last_played_at = COALESCE(?, last_played_at) WHERE id = ? AND ? IS NOT NULL').run(it.playtimeMinutes ?? 0, it.lastPlayedAt ?? null, other.id, it.playtimeMinutes ?? null);
        out.updated++;
      } else {
        out[addOwnership(db, id, { platform, source, externalId: it.externalId, playtimeMinutes: it.playtimeMinutes ?? null, lastPlayedAt: it.lastPlayedAt ?? null })]++;
      }
      if (it.played) db.prepare('UPDATE entries SET played = 1 WHERE id = ?').run(id);
      db.prepare('DELETE FROM import_pending WHERE user_id = ? AND source = ? AND external_id = ?').run(userId, source, it.externalId);
    } else {
      db.prepare('INSERT INTO import_pending (user_id, source, external_id, title, candidates, playtime_minutes, last_played_at, created_at, platform, played) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, source, external_id) DO UPDATE SET title = excluded.title, candidates = excluded.candidates, playtime_minutes = excluded.playtime_minutes, last_played_at = excluded.last_played_at, platform = excluded.platform, played = excluded.played')
        .run(userId, source, it.externalId, it.title, JSON.stringify(it.candidates.slice(0, 6)), it.playtimeMinutes ?? null, it.lastPlayedAt ?? null, t, platform, it.played ? 1 : 0);
      out.pending++;
    }
  }
  return out;
}

/**
 * Le jeu que le membre a déjà sous ce titre exact, s'il n'y en a qu'un. Epic ne se rapproche que par titre :
 * autant tomber sur la fiche déjà là que sur une autre fiche du même nom dans la base de jeux.
 */
export function ownedMatch(db: DatabaseSync, userId: number, title: string): IgdbGame | null {
  const rows = db.prepare('SELECT g.id FROM games g JOIN entries e ON e.game_id = g.id WHERE e.user_id = ? AND g.igdb_id IS NOT NULL AND lower(g.name) = ?').all(userId, cleanTitle(title).toLowerCase()) as { id: number }[];
  if (rows.length !== 1) return null;
  // Without the sagas: the stored ones are not fresh from the game database, and passing them on would mark the game as asked.
  const { id: _id, sagas: _sagas, ...game } = gameById(db, rows[0].id)!;
  return { ...game, igdbId: game.igdbId!, platformHints: [] };
}

/**
 * La base de jeux porte parfois deux fiches du même nom (le jeu et une réédition) : Steam, qui a un identifiant
 * sûr, tombe sur l'une, et Epic, rapproché par titre, sur l'autre. La fiche qui ne vient que d'Epic rejoint alors
 * celle de Steam (de même pour une fiche venue d'un compte de console), avec sa note et son avis si l'autre n'en a pas. On ne fusionne rien d'autre : deux jeux du même
 * nom ajoutés à la main (un remake et son original) restent deux fiches. Renvoie le nombre de fiches fusionnées.
 */
/** Les sources rapprochées par le titre seul, donc susceptibles de tomber sur la mauvaise fiche du même nom. */
const GUESSED = new Set<string>(PROVIDERS.filter((p) => p !== 'steam'));

export function mergeGuessedDuplicates(db: DatabaseSync, userId: number): number {
  type Row = { id: number; name: string; rating: number | null; review: string | null; played: number; rated_at: number | null; sources: string };
  const rows = db.prepare(`SELECT e.id, lower(g.name) AS name, e.rating, e.review, e.played, e.rated_at, group_concat(DISTINCT o.source) AS sources
    FROM entries e JOIN games g ON g.id = e.game_id JOIN ownerships o ON o.entry_id = e.id WHERE e.user_id = ? GROUP BY e.id`).all(userId) as unknown as Row[];
  const byName = new Map<string, Row[]>();
  for (const r of rows) byName.set(r.name, [...(byName.get(r.name) ?? []), r]);
  let merged = 0;
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const keepers = group.filter((r) => r.sources.split(',').includes('steam'));
    if (keepers.length !== 1) continue;
    const keep = keepers[0];
    for (const lose of group.filter((r) => r !== keep && r.sources.split(',').every((s) => GUESSED.has(s)))) {
      db.exec('BEGIN');
      try {
        const owns = db.prepare('SELECT id, platform, source, external_id FROM ownerships WHERE entry_id = ?').all(lose.id) as { id: number; platform: string; source: string; external_id: string | null }[];
        for (const o of owns) {
          const taken = db.prepare('SELECT 1 FROM ownerships WHERE entry_id = ? AND platform = ?').get(keep.id, o.platform);
          if (!taken) db.prepare('UPDATE ownerships SET entry_id = ? WHERE id = ?').run(keep.id, o.id);
          else if (o.external_id) db.prepare('INSERT OR IGNORE INTO import_aliases (user_id, source, external_id, entry_id) VALUES (?, ?, ?, ?)').run(userId, o.source, o.external_id, keep.id);
        }
        db.prepare('UPDATE OR IGNORE import_aliases SET entry_id = ? WHERE entry_id = ?').run(keep.id, lose.id);
        if (keep.rating === null && lose.rating !== null) {
          db.prepare('UPDATE entries SET rating = ?, rated_at = ? WHERE id = ?').run(lose.rating, lose.rated_at, keep.id);
          keep.rating = lose.rating;
        }
        if (keep.review === null && lose.review !== null) {
          db.prepare('UPDATE entries SET review = ? WHERE id = ?').run(lose.review, keep.id);
          keep.review = lose.review;
        }
        if (lose.played) db.prepare('UPDATE entries SET played = 1 WHERE id = ?').run(keep.id);
        db.prepare('DELETE FROM entries WHERE id = ?').run(lose.id);
        db.exec('COMMIT');
        merged++;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }
  return merged;
}

export const PROVIDER_NAMES: Record<Provider, string> = { steam: 'Steam', epic: 'Epic Games', psn: 'PlayStation', xbox: 'Xbox', nintendo: 'Nintendo', quest: 'Meta Quest' };

/** Message montré au membre quand une synchro échoue. */
const SYNC_FAILED = m('La synchronisation a échoué. Réessaie dans un instant.', 'The sync failed. Try again in a moment.');
export function syncErrorMessage(err: unknown, provider?: Provider): Msg {
  const name = provider ? PROVIDER_NAMES[provider] : null;
  const fr = name ?? 'ce service', en = name ?? 'this service';
  if (err instanceof AccountAuthError) return m(`La connexion à ${fr} a expiré. Relie de nouveau ton compte.`, `The connection to ${en} has expired. Link your account again.`);
  if (err instanceof AccountUnavailableError && /quota/.test(err.message)) return m(`${name ?? 'Ce service'} : trop de demandes pour cette heure. Réessaie dans une heure ; ce qui est déjà importé reste.`, `${name ?? 'This service'}: too many requests this hour. Try again in an hour; what is already imported stays.`);
  if (err instanceof AccountUnavailableError) return m(`${name ?? 'Ce service'} ne répond pas comme prévu. Réessaie plus tard ; ce qui est déjà importé reste.`, `${name ?? 'This service'} is not responding as expected. Try again later; what is already imported stays.`);
  if (err instanceof IgdbUnavailableError) return m('La base de jeux ne répond pas. Ce qui a déjà été importé est conservé : relance la synchronisation plus tard.', 'The game database is not responding. What was already imported is kept: run the sync again later.');
  if (err instanceof SteamProfilePrivateError) return m('Ton profil Steam est privé. Dans Steam : Profil, Modifier le profil, Confidentialité, mets « Détails des jeux » sur Public.', 'Your Steam profile is private. In Steam: Profile, Edit Profile, Privacy Settings, set "Game details" to Public.');
  if (err instanceof SteamUnavailableError) return m('Steam ne répond pas. Réessaie dans un instant.', 'Steam is not responding. Try again in a moment.');
  if (err instanceof EpicAuthError) return EPIC_RECONNECT;
  if (err instanceof EpicUnavailableError) return m('Epic ne répond pas. Réessaie dans un instant.', 'Epic is not responding. Try again in a moment.');
  return SYNC_FAILED;
}

const EPIC_RECONNECT = m('La connexion à Epic a expiré. Reconnecte ton compte Epic.', 'The connection to Epic has expired. Reconnect your Epic account.');
const CHUNK = 200;

/** Suggestions pour un titre non reconnu. Si la recherche échoue, le titre attend sans suggestion : la synchro continue. */
async function candidatesFor(ctx: Ctx, title: string): Promise<IgdbGame[]> {
  try {
    return await ctx.igdb!.search(title);
  } catch (err) {
    if (!(err instanceof IgdbUnavailableError)) throw err;
    return [];
  }
}

export type Runner = (job: SyncJob, link: LinkRow, userId: number) => Promise<void>;

export function steamRunner(ctx: Ctx, preloaded?: SteamGame[]): Runner {
  return async (job, link, userId) => {
    const { db } = ctx;
    const owned = preloaded ?? (await ctx.steam!.ownedGames(link.account_id));
    job.total = owned.length;
    const excluded = excludedIds(db, userId, 'steam');
    const have = ownedIds(db, userId, 'steam');
    const aliases = aliasIds(db, userId, 'steam');
    const fresh: SteamGame[] = [];
    for (const g of owned) {
      const ext = String(g.appId);
      const ownershipId = have.get(ext);
      if (ownershipId !== undefined) {
        db.prepare('UPDATE ownerships SET playtime_minutes = ?, last_played_at = COALESCE(?, last_played_at) WHERE id = ?').run(g.playtimeMinutes, g.lastPlayedAt, ownershipId);
        job.updated++;
        job.done++;
      } else if (excluded.has(ext) || aliases.has(ext)) {
        job.done++;
      } else {
        fresh.push(g);
      }
    }
    // Par paquets : si la base de jeux tombe en route, les paquets déjà traités sont acquis.
    for (let i = 0; i < fresh.length; i += CHUNK) {
      const part = fresh.slice(i, i + CHUNK);
      const matches = await ctx.igdb!.bySteamAppIds(part.map((g) => g.appId));
      const items: ImportItem[] = [];
      for (const g of part) {
        const match = matches.get(g.appId) ?? null;
        items.push({ externalId: String(g.appId), title: g.name, match, candidates: match ? [] : await candidatesFor(ctx, g.name), playtimeMinutes: g.playtimeMinutes, lastPlayedAt: g.lastPlayedAt });
      }
      const res = importOwned(ctx, userId, 'steam', items);
      job.added += res.added;
      job.updated += res.updated;
      job.pending += res.pending;
      job.done += part.length;
    }
  };
}

/** Le jeu de la base qui porte ce titre, s'il n'y en a qu'un. */
export function uniqueMatch(title: string, candidates: IgdbGame[]): IgdbGame | null {
  const wanted = normalizeTitle(title);
  const same = candidates.filter((c) => normalizeTitle(c.name) === wanted);
  if (same.length <= 1) return same[0] ?? null;
  // « Control » et « Control: Ultimate Edition » se normalisent pareil : le nom tel quel départage.
  const strict = same.filter((c) => c.name.toLowerCase() === cleanTitle(title).toLowerCase());
  return strict.length === 1 ? strict[0] : null;
}

/** Epic ne donne ni temps de jeu ni identifiant commun avec la base de jeux : le rapprochement se fait par titre. */
export function epicRunner(ctx: Ctx, session: EpicSession): Runner {
  return async (job, _link, userId) => {
    const { db } = ctx;
    const owned = await ctx.epic!.library(session.accessToken);
    job.total = owned.length;
    const excluded = excludedIds(db, userId, 'epic');
    const have = ownedIds(db, userId, 'epic');
    const aliases = aliasIds(db, userId, 'epic');
    for (const g of owned) {
      if (have.has(g.id)) job.updated++;
      else if (!excluded.has(g.id) && !aliases.has(g.id)) {
        const mine = ownedMatch(db, userId, g.title);
        const candidates = mine ? [] : await ctx.igdb!.searchExact(cleanTitle(g.title));
        const match = mine ?? uniqueMatch(g.title, candidates);
        const res = importOwned(ctx, userId, 'epic', [{ externalId: g.id, title: g.title, match, candidates: match ? [] : candidates.length ? candidates : await candidatesFor(ctx, cleanTitle(g.title)) }]);
        job.added += res.added;
        job.updated += res.updated;
        job.pending += res.pending;
      }
      // Ce qu'il faut pour lancer le jeu depuis sa fiche, y compris pour les jeux importés avant.
      if (g.launchRef) db.prepare("UPDATE ownerships SET launch_ref = ? WHERE source = 'epic' AND external_id = ? AND entry_id IN (SELECT id FROM entries WHERE user_id = ?)").run(g.launchRef, g.id, userId);
      job.done++;
    }
  };
}

/**
 * Comptes de console. Comme Epic, le rapprochement se fait par titre ; la console et le temps de jeu viennent du
 * service. Un jeu déjà importé ne reçoit que son temps de jeu : ni la fiche ni la case « joué » ne sont retouchées.
 */
export function accountRunner(ctx: Ctx, provider: Provider, source: AccountSource): Runner {
  return async (job, link, userId) => {
    const { db } = ctx;
    let secret: string;
    try {
      secret = decrypt(link.secret ?? '', ctx.secretKey!);
    } catch {
      throw new AccountAuthError('jeton illisible (SECRET_KEY changée ?)');
    }
    // Seulement si le compte relié est toujours celui de cette tâche : une nouvelle liaison faite entre-temps garde son jeton.
    let current = secret;
    const keep = (fresh: string) => {
      if (fresh === current) return;
      current = fresh;
      const sealed = encrypt(fresh, ctx.secretKey!);
      if (db.prepare('UPDATE links SET secret = ? WHERE user_id = ? AND provider = ? AND secret = ?').run(sealed, userId, provider, link.secret).changes) link.secret = sealed;
    };
    const res = await source.played(secret, keep);
    keep(res.secret);
    job.total = res.games.length;
    const excluded = excludedIds(db, userId, provider);
    const have = ownedIds(db, userId, provider);
    const aliases = aliasIds(db, userId, provider);
    for (const g of res.games) {
      const ownershipId = have.get(g.externalId);
      if (ownershipId !== undefined) {
        db.prepare('UPDATE ownerships SET playtime_minutes = COALESCE(?, playtime_minutes), last_played_at = COALESCE(?, last_played_at) WHERE id = ?').run(g.playtimeMinutes, g.lastPlayedAt, ownershipId);
        job.updated++;
      } else if (!excluded.has(g.externalId) && !aliases.has(g.externalId)) {
        const mine = ownedMatch(db, userId, g.title);
        const candidates = mine ? [] : await ctx.igdb!.searchExact(cleanTitle(g.title));
        const match = mine ?? uniqueMatch(g.title, candidates);
        const out = importOwned(ctx, userId, provider, [{
          externalId: g.externalId, title: g.title, match, platform: g.platform, playtimeMinutes: g.playtimeMinutes, lastPlayedAt: g.lastPlayedAt, played: g.played,
          candidates: match ? [] : candidates.length ? candidates : await candidatesFor(ctx, cleanTitle(g.title)),
        }]);
        job.added += out.added;
        job.updated += out.updated;
        job.pending += out.pending;
      }
      job.done++;
    }
  };
}

export type SyncApi = {
  /** Lance la synchro, ou renvoie celle qui tourne déjà pour ce membre et ce fournisseur. */
  start(userId: number, provider: Provider, runner: Runner): SyncJob | null;
  get(userId: number, provider: Provider): SyncJob | null;
};

export function createSync(ctx: Ctx): SyncApi {
  const jobs = new Map<string, SyncJob>();
  let nextId = 1;
  return {
    get: (userId, provider) => jobs.get(`${userId}:${provider}`) ?? null,
    start(userId, provider, runner) {
      const key = `${userId}:${provider}`;
      const running = jobs.get(key);
      if (running?.state === 'running') return running;
      const link = linkOf(ctx.db, userId, provider);
      if (!link) return null;
      const job: SyncJob = { id: nextId++, provider, state: 'running', total: 0, done: 0, added: 0, updated: 0, pending: 0, error: null };
      jobs.set(key, job);
      // Laisse la requête répondre avant de travailler.
      void Promise.resolve().then(() => runner(job, link, userId)).then(() => { mergeGuessedDuplicates(ctx.db, userId); autoProgress(ctx.db, userId, ctx.now()); }).then(
        () => {
          job.state = 'done';
          ctx.db.prepare('UPDATE links SET last_sync_at = ?, last_error = NULL WHERE user_id = ? AND provider = ?').run(ctx.now(), userId, provider);
        },
        (err) => {
          job.state = 'error';
          const message = syncErrorMessage(err, provider);
          job.error = pack(message);
          if (message === SYNC_FAILED) console.error(`[ludorr] synchro ${provider} du membre ${userId} :`, err);
          ctx.db.prepare('UPDATE links SET last_error = ? WHERE user_id = ? AND provider = ?').run(job.error, userId, provider);
        },
      );
      return job;
    },
  };
}

type PendingRow = { id: number; user_id: number; source: Provider; platform: PlatformId | null; played: number; external_id: string; title: string; candidates: string; playtime_minutes: number | null; last_played_at: number | null };

/** Une tâche telle qu'on la montre : son erreur dans la langue de la requête. */
const shown = (c: Context, job: SyncJob | null): SyncJob | null => (job ? { ...job, error: unpack(job.error, langOf(c)) } : null);

export function registerSync(app: Hono, ctx: Ctx): void {
  const { db, now } = ctx;
  const sync = createSync(ctx);
  ctx.sync = sync;
  const ready = (p: Provider) => !!ctx.igdb && (p === 'steam' ? !!ctx.steam : p === 'epic' ? !!ctx.epic && !!ctx.secretKey : !!ctx.accounts?.[p] && !!ctx.secretKey);

  app.get('/api/links', (c) => {
    const rows = db.prepare('SELECT * FROM links WHERE user_id = ? ORDER BY provider').all(viewerOf(c).userId) as unknown as LinkRow[];
    const out: LinkInfo[] = rows.map((l) => ({ provider: l.provider, label: l.label, lastSyncAt: l.last_sync_at, lastError: unpack(l.last_error, langOf(c)) }));
    return c.json(out);
  });

  app.post('/api/links/steam', async (c) => {
    if (!ready('steam')) return fail(c, 503, 'steam_unavailable', m('L’import Steam n’est pas configuré sur ce serveur.', 'The Steam import is not set up on this server.'));
    const input = String((await body(c)).input ?? '').trim().slice(0, 200);
    if (!input) return fail(c, 400, 'steam_input', m('Colle l’adresse de ton profil Steam ou ton SteamID.', 'Paste your Steam profile address or your SteamID.'));
    const me = viewerOf(c).userId;
    try {
      const steamId = await ctx.steam!.resolve(input);
      // Lu tout de suite : on sait d'emblée si le profil est privé, et la synchro n'a pas à le relire.
      const owned = await ctx.steam!.ownedGames(steamId);
      saveLink(db, me, 'steam', steamId, steamId);
      sync.start(me, 'steam', steamRunner(ctx, owned));
      return c.json({ steamId });
    } catch (err) {
      if (err instanceof SteamNotFoundError) return fail(c, 404, 'steam_not_found', m('Profil Steam introuvable. Vérifie l’adresse ou le pseudo.', 'Steam profile not found. Check the address or the name.'));
      if (err instanceof SteamProfilePrivateError) return fail(c, 409, 'steam_private', syncErrorMessage(err));
      if (err instanceof SteamUnavailableError) return fail(c, 503, 'steam_unavailable', syncErrorMessage(err));
      throw err;
    }
  });

  app.post('/api/links/epic', async (c) => {
    if (!ready('epic')) return fail(c, 503, 'epic_unavailable', m('L’import Epic Games n’est pas configuré sur ce serveur.', 'The Epic Games import is not set up on this server.'));
    const code = parseEpicCode(String((await body(c)).code ?? '').slice(0, 4000));
    if (!code) return fail(c, 400, 'epic_code', m('Colle le code affiché par Epic après la connexion.', 'Paste the code Epic shows after you sign in.'));
    const me = viewerOf(c).userId;
    try {
      const session = await ctx.epic!.exchangeCode(code);
      saveLink(db, me, 'epic', session.accountId, session.displayName, encrypt(session.refreshToken, ctx.secretKey!));
      sync.start(me, 'epic', epicRunner(ctx, session));
      return c.json({ displayName: session.displayName });
    } catch (err) {
      if (err instanceof EpicAuthError) return fail(c, 400, 'epic_code', m('Epic a refusé ce code. Il ne sert qu’une fois et expire vite : rouvre la page de connexion et recopie le nouveau.', 'Epic rejected this code. It works only once and expires fast: open the sign-in page again and copy the new one.'));
      if (err instanceof EpicUnavailableError) return fail(c, 503, 'epic_unavailable', syncErrorMessage(err));
      throw err;
    }
  });

  /** Renouvelle la session Epic du membre ; le nouveau jeton remplace l'ancien, qui ne sert qu'une fois. */
  async function epicSession(userId: number, link: LinkRow): Promise<EpicSession> {
    let refreshToken: string;
    try {
      refreshToken = decrypt(link.secret ?? '', ctx.secretKey!);
    } catch {
      throw new EpicAuthError('jeton illisible (SECRET_KEY changée ?)');
    }
    const session = await ctx.epic!.refresh(refreshToken);
    db.prepare("UPDATE links SET secret = ? WHERE user_id = ? AND provider = 'epic'").run(encrypt(session.refreshToken, ctx.secretKey!), userId);
    return session;
  }

  // ---- comptes de console : mêmes routes pour PlayStation, Nintendo, Xbox et Meta Quest ----

  // Ce que la page de connexion doit nous rendre (secret du défi Nintendo, état Microsoft), le temps que le membre revienne.
  const begun = new Map<string, { state: string; at: number }>();
  const BEGUN_FOR = 30 * 60_000;
  /** `keep` : pour un collage, que le membre peut rater puis refaire depuis la même page. */
  const takeState = (userId: number, provider: Provider, keep = false): string | undefined => {
    const key = `${userId}:${provider}`;
    const b = begun.get(key);
    if (!keep) begun.delete(key);
    return b && now() - b.at < BEGUN_FOR ? b.state : undefined;
  };
  const REFUSED: Record<string, Msg> = {
    psn: m('PlayStation a refusé ce jeton. Il expire vite : reconnecte-toi sur playstation.com, rouvre la page du jeton et recopie le nouveau.', 'PlayStation rejected this token. It expires fast: sign in again on playstation.com, reopen the token page and copy the new one.'),
    nintendo: m('Nintendo a refusé ce lien. Il ne sert qu’une fois et expire vite : rouvre la page de connexion depuis ici et recopie le lien du bouton rouge.', 'Nintendo rejected this link. It works only once and expires fast: open the sign-in page again from here and copy the link of the red button.'),
    quest: m('Meta a refusé ce jeton. Reconnecte-toi sur secure.oculus.com et recopie la valeur du cookie oc_ac_at.', 'Meta rejected this token. Sign in again on secure.oculus.com and copy the value of the oc_ac_at cookie.'),
    xbox: m('OpenXBL a refusé cette clé. Vérifie que tu l’as copiée en entier depuis xbl.io, ou crée-en une nouvelle.', 'OpenXBL rejected this key. Check that you copied all of it from xbl.io, or create a new one.'),
  };
  /** Relie le compte et lance le premier import. */
  async function connectAccount(userId: number, provider: Provider, input: string, state: string | undefined): Promise<string> {
    const source = ctx.accounts![provider]!;
    const session = await source.connect(input, state);
    saveLink(db, userId, provider, session.accountId, session.label, encrypt(session.secret, ctx.secretKey!));
    begun.delete(`${userId}:${provider}`);
    sync.start(userId, provider, accountRunner(ctx, provider, source));
    return session.label;
  }

  app.get('/api/links/:provider/begin', (c) => {
    const provider = c.req.param('provider');
    if (!isProvider(provider) || provider === 'steam' || provider === 'epic') return fail(c, 404, 'fournisseur_inconnu');
    const source = ready(provider) ? ctx.accounts![provider]! : null;
    if (!source) return fail(c, 503, `${provider}_unavailable`, m('Cet import n’est pas configuré sur ce serveur.', 'This import is not set up on this server.'));
    if (!source.begin) return fail(c, 404, 'sans_page_de_connexion');
    const { url, state } = source.begin();
    begun.set(`${viewerOf(c).userId}:${provider}`, { state, at: now() });
    return c.json({ url });
  });

  // Retour d'une connexion par redirection (aucun service ne s'en sert aujourd'hui) : une navigation, pas un appel de l'app. On ramène toujours aux réglages.
  app.get('/api/links/:provider/callback', async (c) => {
    const provider = c.req.param('provider');
    if (!isProvider(provider)) return c.redirect('/#/reglages');
    const back = (problem?: string) => c.redirect(problem ? `/?${provider}=${problem}#/reglages` : '/#/reglages');
    if (!ready(provider) || !ctx.accounts?.[provider]?.begin) return back('refuse');
    const me = viewerOf(c).userId;
    const state = takeState(me, provider);
    const code = c.req.query('code');
    if (!state || !code || c.req.query('state') !== state) return back('refuse');
    try {
      await connectAccount(me, provider, code, state);
      return back();
    } catch (err) {
      if (err instanceof AccountAuthError) return back(provider === 'xbox' && /profil Xbox|compte enfant|âge|pays/.test(err.message) ? 'profil' : 'refuse');
      if (err instanceof AccountUnavailableError) return back('panne');
      throw err;
    }
  });

  app.post('/api/links/:provider', async (c) => {
    const provider = c.req.param('provider');
    if (!isProvider(provider)) return fail(c, 404, 'fournisseur_inconnu');
    if (!ready(provider) || !ctx.accounts?.[provider]) return fail(c, 503, `${provider}_unavailable`, m(`L’import ${PROVIDER_NAMES[provider]} n’est pas configuré sur ce serveur.`, `The ${PROVIDER_NAMES[provider]} import is not set up on this server.`));
    const input = String((await body(c)).input ?? '').trim().slice(0, 8000);
    if (ctx.accounts[provider]!.redirectOnly) return fail(c, 400, `${provider}_refuse`, REFUSED[provider]);
    if (!input) return fail(c, 400, `${provider}_refuse`, m('Colle d’abord ce que la page t’a donné.', 'First paste what the page gave you.'));
    const me = viewerOf(c).userId;
    try {
      return c.json({ label: await connectAccount(me, provider, input, takeState(me, provider, true)) });
    } catch (err) {
      if (err instanceof AccountAuthError) return fail(c, 400, `${provider}_refuse`, REFUSED[provider] ?? m('La liaison a été refusée.', 'The link was rejected.'));
      if (err instanceof AccountUnavailableError) return fail(c, 503, `${provider}_unavailable`, syncErrorMessage(err, provider));
      throw err;
    }
  });

  app.delete('/api/links/:provider', (c) => {
    db.prepare('DELETE FROM links WHERE user_id = ? AND provider = ?').run(viewerOf(c).userId, c.req.param('provider'));
    return c.json({ ok: true });
  });

  app.post('/api/sync/:provider', async (c) => {
    const provider = c.req.param('provider');
    if (!isProvider(provider)) return fail(c, 404, 'fournisseur_inconnu');
    if (!ready(provider)) return fail(c, 503, `${provider}_unavailable`, m('Cet import n’est pas configuré sur ce serveur.', 'This import is not set up on this server.'));
    const me = viewerOf(c).userId;
    const running = sync.get(me, provider);
    if (running?.state === 'running') return c.json(shown(c, running));
    const link = linkOf(db, me, provider);
    if (!link) return fail(c, 409, 'compte_non_relie', m('Relie d’abord ton compte.', 'Link your account first.'));
    let runner: Runner;
    if (provider === 'steam') runner = steamRunner(ctx);
    else if (provider !== 'epic') runner = accountRunner(ctx, provider, ctx.accounts![provider]!);
    else {
      // La session se renouvelle avant de lancer la tâche : un jeton expiré se voit tout de suite.
      try {
        runner = epicRunner(ctx, await epicSession(me, link));
      } catch (err) {
        if (!(err instanceof EpicAuthError) && !(err instanceof EpicUnavailableError)) throw err;
        const message = syncErrorMessage(err);
        db.prepare('UPDATE links SET last_error = ? WHERE user_id = ? AND provider = ?').run(pack(message), me, provider);
        return err instanceof EpicAuthError ? fail(c, 409, 'epic_reconnect', message) : fail(c, 503, 'epic_unavailable', message);
      }
    }
    return c.json(shown(c, sync.start(me, provider, runner)));
  });

  app.get('/api/sync/:provider', (c) => {
    const provider = c.req.param('provider');
    return c.json(isProvider(provider) ? shown(c, sync.get(viewerOf(c).userId, provider)) : null);
  });

  const pendingFor = (userId: number, id: number) => (db.prepare('SELECT * FROM import_pending WHERE id = ? AND user_id = ?').get(id, userId) as unknown as PendingRow | undefined) ?? null;

  app.get('/api/pending', (c) => {
    const rows = db.prepare('SELECT * FROM import_pending WHERE user_id = ? ORDER BY title COLLATE NOCASE').all(viewerOf(c).userId) as unknown as PendingRow[];
    const out: Pending[] = rows.map((p) => ({ id: p.id, source: p.source, platform: p.platform ?? (p.source as PlatformId), externalId: p.external_id, title: p.title, candidates: JSON.parse(p.candidates) as IgdbGame[] }));
    return c.json(out);
  });

  app.post('/api/pending/:id/resolve', async (c) => {
    const me = viewerOf(c).userId;
    const p = pendingFor(me, Number(c.req.param('id')));
    if (!p) return fail(c, 404, 'titre_inconnu');
    const b = await body(c);
    let gameId: number;
    if (b.asIs === true) {
      gameId = upsertGame(db, { igdbId: null, name: p.title, coverImageId: p.source === 'steam' ? `steam:${p.external_id}` : null, releaseDate: null, genres: [], themes: [], modes: [], summary: null }, now());
    } else {
      if (!ctx.igdb) return fail(c, 503, 'igdb_unavailable');
      const igdbId = Number(b.igdbId);
      if (!Number.isInteger(igdbId)) return fail(c, 400, 'jeu_invalide');
      let game: IgdbGame | undefined;
      try {
        [game] = await ctx.igdb.byIds([igdbId]);
      } catch (err) {
        if (err instanceof IgdbUnavailableError) return fail(c, 503, 'igdb_unavailable', m('La base de jeux ne répond pas. Réessaie dans un instant.', 'The game database is not responding. Try again in a moment.'));
        throw err;
      }
      if (!game) return fail(c, 404, 'jeu_inconnu');
      gameId = upsertGame(db, strip(game), now());
    }
    const { id } = ensureEntry(db, me, gameId, now());
    addOwnership(db, id, { platform: p.platform ?? (p.source as PlatformId), source: p.source, externalId: p.external_id, playtimeMinutes: p.playtime_minutes, lastPlayedAt: p.last_played_at });
    if (p.played) db.prepare('UPDATE entries SET played = 1 WHERE id = ?').run(id);
    db.prepare('DELETE FROM import_pending WHERE id = ?').run(p.id);
    return c.json(entryFor(db, me, id));
  });

  app.post('/api/pending/:id/ignore', (c) => {
    const me = viewerOf(c).userId;
    const p = pendingFor(me, Number(c.req.param('id')));
    if (!p) return fail(c, 404, 'titre_inconnu');
    exclude(db, me, p.source, p.external_id);
    db.prepare('DELETE FROM import_pending WHERE id = ?').run(p.id);
    return c.json({ ok: true });
  });
}
