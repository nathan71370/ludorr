// Types partagés entre le serveur et le client (le client n'importe que des types d'ici).
import type { PlatformId } from './platforms.ts';
export type { PlatformId } from './platforms.ts';

export type Game = {
  id: number;
  igdbId: number | null;
  name: string;
  coverImageId: string | null;
  /** date de sortie, en millisecondes */
  releaseDate: number | null;
  genres: string[];
  themes: string[];
  modes: string[];
  summary: string | null;
  /** durée moyenne pour finir le jeu, d'après la base de jeux ; absente si inconnue */
  timeToBeatMinutes?: number | null;
  /** series and franchises the game database attaches to this very game; empty if none or not asked yet */
  sagas?: string[];
};

export type Source = Provider | 'manual';
/** D'où vient un jeu importé. Steam et Epic sont aussi des plateformes ; les autres couvrent plusieurs machines. */
export type Provider = 'steam' | 'epic' | 'psn' | 'xbox' | 'nintendo' | 'quest';
export const PROVIDERS: Provider[] = ['steam', 'epic', 'psn', 'xbox', 'nintendo', 'quest'];

export type Ownership = {
  platform: PlatformId;
  source: Source;
  stillOwned: boolean;
  physical: boolean;
  playtimeMinutes: number | null;
  lastPlayedAt: number | null;
  /** lien qui ouvre le jeu dans son lanceur sur l'ordinateur, s'il y en a un */
  launchUrl?: string | null;
};

/** Où le membre en est d'un jeu. « backlog » = à faire, pas encore commencé. */
/** « retired » = rangé : un jeu sans fin (multijoueur, bac à sable) auquel on a joué et auquel on ne joue plus. */
export type Progress = 'playing' | 'finished' | 'retired' | 'dropped' | 'backlog';
export const PROGRESS: Progress[] = ['playing', 'finished', 'retired', 'dropped', 'backlog'];

export type Entry = {
  id: number;
  game: Game;
  rating: number | null;
  review: string | null;
  /** coché à la main, ou du temps de jeu importé */
  played: boolean;
  /** ni note, ni avis, ni temps de jeu, ni coché */
  neverPlayed: boolean;
  progress: Progress | null;
  ownerships: Ownership[];
  createdAt: number;
  updatedAt: number;
  ratedAt: number | null;
};

export type IgdbGame = Omit<Game, 'id'> & { igdbId: number; platformHints: PlatformId[] };

export interface Igdb {
  search(q: string): Promise<IgdbGame[]>;
  byIds(ids: number[]): Promise<IgdbGame[]>;
  bySteamAppIds(appIds: number[]): Promise<Map<number, IgdbGame>>;
  searchExact(title: string): Promise<IgdbGame[]>;
  /** identifiant IGDB → minutes pour finir le jeu, pour ceux dont la durée est connue */
  timeToBeat?(igdbIds: number[]): Promise<Map<number, number>>;
  /** IGDB id → series and franchises of that game; a game the database knows without any gets an empty list */
  sagas?(igdbIds: number[]): Promise<Map<number, string[]>>;
}

export type SteamGame = { appId: number; name: string; playtimeMinutes: number; lastPlayedAt: number | null };
export interface Steam {
  /** SteamID64, URL de profil ou pseudo personnalisé → SteamID64 */
  resolve(input: string): Promise<string>;
  ownedGames(steamId: string): Promise<SteamGame[]>;
}

export type EpicSession = { accessToken: string; refreshToken: string; accountId: string; displayName: string };
export interface Epic {
  loginUrl: string;
  exchangeCode(code: string): Promise<EpicSession>;
  refresh(refreshToken: string): Promise<EpicSession>;
  /** launchRef : « espace:fiche:application », ce qu'il faut au lanceur Epic pour démarrer le jeu */
  library(accessToken: string): Promise<{ id: string; title: string; launchRef?: string }[]>;
}

export type PickFilters = {
  genres?: string[];
  themes?: string[];
  modes?: string[];
  platforms?: PlatformId[];
  played?: 'never' | 'played';
  progress?: Progress;
  rated?: boolean;
  minRating?: number;
  /** 'YYYY-MM-DD' */
  releasedAfter?: string;
  releasedBefore?: string;
  /** défaut : true */
  stillOwned?: boolean;
  maxPlaytimeMinutes?: number;
  /** durée pour finir le jeu */
  maxTimeToBeatMinutes?: number;
  minTimeToBeatMinutes?: number;
  text?: string;
};
export type Vocabulary = { genres: string[]; themes: string[]; modes: string[]; platforms: PlatformId[] };
export interface Interpreter {
  interpret(sentence: string, vocab: Vocabulary, today: string): Promise<PickFilters>;
}
export type PickResult = {
  entry: Entry | null;
  candidates: number;
  filters: PickFilters;
  source: 'llm' | 'keywords' | 'manual';
  loosen: keyof PickFilters | null;
};

export type SyncJob = {
  id: number;
  provider: Provider;
  state: 'running' | 'done' | 'error';
  total: number;
  done: number;
  added: number;
  updated: number;
  pending: number;
  error: string | null;
};

export type Pending = { id: number; source: Provider; platform: PlatformId; externalId: string; title: string; candidates: IgdbGame[] };
export type LinkInfo = { provider: Provider; label: string; lastSyncAt: number | null; lastError: string | null };

export type Stats = {
  totals: { games: number; played: number; rated: number; neverPlayed: number; notOwnedAnymore: number; averageRating: number | null; steamHours: number };
  byGenre: { genre: string; games: number; played: number; rated: number; averageRating: number | null }[];
  favoriteGenres: { genre: string; score: number; averageRating: number; rated: number }[];
  byPlatform: { platform: PlatformId; games: number }[];
  ratingHistogram: { rating: number; count: number }[];
  byReleaseYear: { year: number; games: number }[];
  byMode: { mode: string; games: number }[];
  byProgress: { progress: Progress; games: number }[];
  top: Entry[];
};

export type Who = { userId: number; pseudo: string };
/** Un jeu voulu par moi ou par un autre membre. */
export type Wish = { game: Game; mine: boolean; iOwn: boolean; wantedBy: Who[]; ownedBy: Who[]; createdAt: number };
export type ActivityKind = 'added' | 'rated' | 'reviewed' | 'progress' | 'wished';
/** `value` : la note pour « rated », l'avancement pour « progress ». */
export type Activity = { id: number; userId: number; pseudo: string; kind: ActivityKind; value: string | null; at: number; game: Game };
/** Un de mes jeux jamais joués, que d'autres membres ont bien noté. */
export type Suggestion = { entry: Entry; fans: (Who & { rating: number })[] };

/** Ce que l'app annonce à un membre. « recap » : le bilan de l'année `value` est prêt. */
export type Notice = {
  id: number;
  /** « vote » : un vote auquel je suis convié (`value` = son numéro) ; « vote_result » : il est clos */
  kind: 'recap' | 'vote' | 'vote_result' | 'release';
  value: string;
  /** qui a lancé le vote, quel jeu a gagné */
  data: { by?: string; game?: string };
  createdAt: number;
  read: boolean;
};

export type VoteOption = { game: Game; voters: Who[]; mine: boolean };
/** Un vote entre membres pour choisir à quoi jouer. On approuve autant de jeux qu'on veut. */
export type Vote = {
  id: number;
  by: Who;
  /** c'est moi qui l'ai lancé */
  mine: boolean;
  open: boolean;
  createdAt: number;
  members: (Who & { voted: boolean })[];
  options: VoteOption[];
  winner: Game | null;
  /** pour celui qui l'a lancé, tant qu'il est ouvert : les autres jeux que tout le monde a */
  canAdd: Game[];
};

/** Ce qu'un membre a fait d'une année. Les heures par année ne sont pas connues : les plateformes ne donnent qu'un total. */
export type Recap = {
  year: number;
  /** années où il s'est passé quelque chose, la plus récente d'abord */
  years: number[];
  totals: { added: number; rated: number; finished: number; averageRating: number | null };
  /** les mieux notés de l'année */
  best: Entry[];
  finished: Entry[];
  genres: { genre: string; games: number }[];
  /** les membres qui ont noté des jeux cette année ; vide si on est seul */
  group: (Who & { rated: number; averageRating: number })[];
  groupFavorite: { game: Game; averageRating: number; raters: number } | null;
};

export type ListSummary = { id: number; name: string; ranked: boolean; count: number; gameIds: number[]; covers: Pick<Game, 'name' | 'coverImageId'>[] };
/** Une liste de jeux et son contenu, dans l'ordre. `ranked` : l'ordre est un classement. */
export type GameList = { id: number; name: string; ranked: boolean; mine: boolean; userId: number; owner: string; games: Game[] };

export type Features = { igdb: boolean; steam: boolean; epic: boolean; psn: boolean; xbox: boolean; nintendo: boolean; quest: boolean; /** the member has their own key for the model that reads "What are we playing?" */ llm: boolean; /** the server can keep such keys (SECRET_KEY is set) */ llmKeys: boolean };
export type Me = { userId: number; pseudo: string; isAdmin: boolean; avatarUrl: string | null; logoutHref: string | null; accountHref: string | null; /** where the home button of the header leads; no button without it */ homeHref: string | null; authMode: 'oidc' | 'local' | 'none'; features: Features; epicLoginUrl: string | null };
export type MemberSummary = { userId: number; pseudo: string; avatarUrl: string | null; games: number; rated: number; averageRating: number | null; wishes: number };
export type Opinion = { userId: number; pseudo: string; rating: number | null; review: string | null };
