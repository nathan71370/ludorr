import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  db.exec(`
    -- Cache local d'IGDB, partagé entre membres. igdb_id nul = jeu « hors base ».
    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      igdb_id INTEGER UNIQUE,
      name TEXT NOT NULL,
      cover_image_id TEXT,
      release_date INTEGER,
      genres TEXT NOT NULL DEFAULT '[]',
      themes TEXT NOT NULL DEFAULT '[]',
      modes TEXT NOT NULL DEFAULT '[]',
      summary TEXT,
      fetched_at INTEGER NOT NULL
    );
    -- Une fiche par (membre, jeu) : une seule note, un seul avis.
    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      game_id INTEGER NOT NULL REFERENCES games(id),
      rating REAL,
      review TEXT,
      played INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      rated_at INTEGER,
      UNIQUE (user_id, game_id)
    );
    CREATE INDEX IF NOT EXISTS entries_user ON entries(user_id);
    CREATE INDEX IF NOT EXISTS entries_game ON entries(game_id);
    -- Un blason par (fiche, plateforme).
    CREATE TABLE IF NOT EXISTS ownerships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
      platform TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual',
      external_id TEXT,
      still_owned INTEGER NOT NULL DEFAULT 1,
      physical INTEGER NOT NULL DEFAULT 0,
      playtime_minutes INTEGER,
      last_played_at INTEGER,
      UNIQUE (entry_id, platform)
    );
    CREATE INDEX IF NOT EXISTS ownerships_entry ON ownerships(entry_id);
    -- Comptes reliés. secret = jeton qui permet de relire le compte (Epic, consoles), chiffré.
    CREATE TABLE IF NOT EXISTS links (
      user_id INTEGER NOT NULL,
      provider TEXT NOT NULL,
      account_id TEXT NOT NULL,
      label TEXT NOT NULL,
      secret TEXT,
      last_sync_at INTEGER,
      last_error TEXT,
      PRIMARY KEY (user_id, provider)
    );
    -- Titres importés sans correspondance sûre dans IGDB.
    CREATE TABLE IF NOT EXISTS import_pending (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      source TEXT NOT NULL,
      external_id TEXT NOT NULL,
      title TEXT NOT NULL,
      candidates TEXT NOT NULL DEFAULT '[]',
      playtime_minutes INTEGER,
      last_played_at INTEGER,
      created_at INTEGER NOT NULL,
      UNIQUE (user_id, source, external_id)
    );
    -- Identifiants externes supplémentaires d'une fiche : Steam vend parfois un même jeu sous plusieurs identifiants.
    CREATE TABLE IF NOT EXISTS import_aliases (
      user_id INTEGER NOT NULL,
      source TEXT NOT NULL,
      external_id TEXT NOT NULL,
      entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, source, external_id)
    );
    -- Jeux importés que le membre a supprimés ou ignorés : une resynchronisation ne les ramène pas.
    CREATE TABLE IF NOT EXISTS exclusions (
      user_id INTEGER NOT NULL,
      source TEXT NOT NULL,
      external_id TEXT NOT NULL,
      PRIMARY KEY (user_id, source, external_id)
    );
  `);
  // Ajouts faits après la première mise en ligne.
  const has = (table: string, column: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
  // La console d'un titre en attente : une source comme PlayStation couvre plusieurs machines.
  if (!has('import_pending', 'platform')) db.exec('ALTER TABLE import_pending ADD COLUMN platform TEXT');
  // Le service d'origine dit que le membre y a joué (PlayStation, Nintendo, Xbox).
  if (!has('import_pending', 'played')) db.exec('ALTER TABLE import_pending ADD COLUMN played INTEGER NOT NULL DEFAULT 0');
  // Où le membre en est du jeu : playing, finished, dropped, backlog, ou rien.
  if (!has('entries', 'progress')) db.exec('ALTER TABLE entries ADD COLUMN progress TEXT');
  // Durée pour finir le jeu d'après la base de jeux, et quand on l'a demandée (même sans réponse).
  db.exec("UPDATE ownerships SET physical = 0 WHERE physical = 1 AND platform IN ('steam', 'epic', 'battlenet', 'xbox_pc', 'quest', 'ios', 'android')");
  if (!has('ownerships', 'launch_ref')) db.exec('ALTER TABLE ownerships ADD COLUMN launch_ref TEXT');
  if (!has('games', 'ttb_minutes')) db.exec('ALTER TABLE games ADD COLUMN ttb_minutes INTEGER; ALTER TABLE games ADD COLUMN ttb_checked_at INTEGER;');
  // Series and franchises of the game according to the game database, and when they were asked (even with no answer).
  if (!has('games', 'sagas')) db.exec("ALTER TABLE games ADD COLUMN sagas TEXT NOT NULL DEFAULT '[]'; ALTER TABLE games ADD COLUMN sagas_checked_at INTEGER;");
  db.exec(`
    -- Jeux qu'un membre veut sans les avoir.
    CREATE TABLE IF NOT EXISTS wishes (
      user_id INTEGER NOT NULL,
      game_id INTEGER NOT NULL REFERENCES games(id),
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, game_id)
    );
    -- Gestes des membres, pour le fil d'activité : added, rated, reviewed, progress, wished.
    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      game_id INTEGER NOT NULL REFERENCES games(id),
      kind TEXT NOT NULL,
      value TEXT,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS activity_at ON activity(at);
    -- Listes de jeux d'un membre ; ranked = l'ordre est un classement.
    CREATE TABLE IF NOT EXISTS lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      ranked INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS list_items (
      list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
      game_id INTEGER NOT NULL REFERENCES games(id),
      position INTEGER NOT NULL,
      PRIMARY KEY (list_id, game_id)
    );
  `);
  db.exec(`
    -- Ce que l'app a à dire à un membre (bilan de l'année prêt…). Une seule fois par sujet.
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      value TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      read_at INTEGER,
      UNIQUE (user_id, kind, value)
    );
    -- Appareils qui reçoivent les alertes d'un membre.
    CREATE TABLE IF NOT EXISTS push_subs (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT 'fr',
      created_at INTEGER NOT NULL
    );
    -- Votes pour choisir à quoi jouer.
    CREATE TABLE IF NOT EXISTS votes (
      id INTEGER PRIMARY KEY,
      created_by INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      closed_at INTEGER,
      winner_game_id INTEGER REFERENCES games(id)
    );
    CREATE TABLE IF NOT EXISTS vote_members (
      vote_id INTEGER NOT NULL REFERENCES votes(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL,
      voted_at INTEGER,
      PRIMARY KEY (vote_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS vote_options (
      vote_id INTEGER NOT NULL REFERENCES votes(id) ON DELETE CASCADE,
      game_id INTEGER NOT NULL REFERENCES games(id),
      PRIMARY KEY (vote_id, game_id)
    );
    CREATE TABLE IF NOT EXISTS vote_ballots (
      vote_id INTEGER NOT NULL REFERENCES votes(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL,
      game_id INTEGER NOT NULL,
      PRIMARY KEY (vote_id, user_id, game_id)
    );
    -- Reprises de données faites une seule fois.
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
  `);
  // Le dernier lancement du jeu dont l'avancement automatique a déjà tenu compte.
  if (!has('notifications', 'data')) db.exec('ALTER TABLE notifications ADD COLUMN data TEXT');
  if (!has('entries', 'auto_played_at')) db.exec('ALTER TABLE entries ADD COLUMN auto_played_at INTEGER');
  db.exec('CREATE TABLE IF NOT EXISTS mcp_tokens (user_id INTEGER PRIMARY KEY, pseudo TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, last_used_at INTEGER)');
  // Each member's own key for the model that reads "What are we playing?"; secret is encrypted.
  db.exec('CREATE TABLE IF NOT EXISTS llm_keys (user_id INTEGER PRIMARY KEY, provider TEXT NOT NULL, secret TEXT NOT NULL, model TEXT, base_url TEXT, updated_at INTEGER NOT NULL)');
  progressFromPlaytime(db);
  return db;
}

/**
 * Reprise unique, à l'arrivée de l'avancement : un jeu noté, sans statut, avec du temps de jeu passe en « en cours ».
 * Ne touche à aucun statut déjà posé, et ne rejoue jamais (un statut retiré ensuite à la main reste retiré).
 */
export function progressFromPlaytime(db: DatabaseSync): void {
  if (db.prepare("SELECT 1 FROM meta WHERE key = 'progress_from_playtime'").get()) return;
  db.prepare("UPDATE entries SET progress = 'playing', played = 1 WHERE progress IS NULL AND rating IS NOT NULL AND EXISTS (SELECT 1 FROM ownerships o WHERE o.entry_id = entries.id AND o.playtime_minutes > 0)").run();
  db.prepare("INSERT INTO meta (key, value) VALUES ('progress_from_playtime', 'fait')").run();
}
