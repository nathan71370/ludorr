import { getLang, locale } from './i18n.ts';
import { PLATFORMS, type PlatformId, type Progress } from './types.ts';

const GENRES: Record<string, string> = {
  'Role-playing (RPG)': 'RPG', Simulator: 'Simulation', Strategy: 'Stratégie', Adventure: 'Aventure', Indie: 'Indé', Shooter: 'Tir',
  Platform: 'Plateforme', Puzzle: 'Réflexion', Racing: 'Course', Sport: 'Sport', Fighting: 'Combat', "Hack and slash/Beat 'em up": 'Beat’em up',
  'Turn-based strategy (TBS)': 'Stratégie tour par tour', 'Real Time Strategy (RTS)': 'Stratégie temps réel', 'Card & Board Game': 'Cartes et plateau',
  Music: 'Musique', Arcade: 'Arcade', Tactical: 'Tactique', 'Point-and-click': 'Point-and-click', 'Visual Novel': 'Roman visuel', MOBA: 'MOBA',
  Pinball: 'Flipper', 'Quiz/Trivia': 'Quiz',
};
const MODES: Record<string, string> = {
  'Single player': 'Solo', Multiplayer: 'Multijoueur', 'Co-operative': 'Coop', 'Split screen': 'Écran partagé',
  'Massively Multiplayer Online (MMO)': 'MMO', 'Battle Royale': 'Battle royale',
};
const THEMES: Record<string, string> = {
  Action: 'Action', Fantasy: 'Fantasy', 'Science fiction': 'Science-fiction', Horror: 'Horreur', Survival: 'Survie', 'Open world': 'Monde ouvert',
  Sandbox: 'Bac à sable', Stealth: 'Infiltration', Comedy: 'Humour', Historical: 'Historique', Business: 'Gestion', Warfare: 'Guerre', Mystery: 'Mystère',
  Party: 'Fête', Thriller: 'Thriller', Drama: 'Drame', Kids: 'Enfants', Educational: 'Éducatif', '4X (explore, expand, exploit, and exterminate)': '4X',
  'Non-fiction': 'Non-fiction', Romance: 'Romance', Erotic: 'Érotique',
};

// En anglais, les noms d'IGDB servent tels quels, sauf ceux-ci, trop longs ou maladroits.
const GENRES_EN: Record<string, string> = {
  'Role-playing (RPG)': 'RPG', Simulator: 'Simulation', Platform: 'Platformer', "Hack and slash/Beat 'em up": 'Beat ’em up',
  'Turn-based strategy (TBS)': 'Turn-based strategy', 'Real Time Strategy (RTS)': 'Real-time strategy', 'Card & Board Game': 'Cards & board', 'Quiz/Trivia': 'Quiz',
};
const MODES_EN: Record<string, string> = { 'Co-operative': 'Co-op', 'Massively Multiplayer Online (MMO)': 'MMO', 'Battle Royale': 'Battle royale' };
const THEMES_EN: Record<string, string> = { '4X (explore, expand, exploit, and exterminate)': '4X' };
const PLATFORMS_EN: Partial<Record<PlatformId, { name: string; short?: string }>> = {
  pc_other: { name: 'PC (other)' }, xbox: { name: 'Xbox (original)' }, other: { name: 'Other machine', short: 'Other' },
};
const fr = () => getLang() === 'fr';

export const ALL_GENRES = Object.keys(GENRES);
export const ALL_MODES = Object.keys(MODES);
export const genreLabel = (g: string) => (fr() ? GENRES[g] : GENRES_EN[g]) ?? g;
export const modeLabel = (m: string) => (fr() ? MODES[m] : MODES_EN[m]) ?? m;
const PROGRESS_FR: Record<Progress, string> = { playing: 'En cours', finished: 'Terminé', retired: 'Rangé', dropped: 'Abandonné', backlog: 'À faire' };
const PROGRESS_EN: Record<Progress, string> = { playing: 'Playing', finished: 'Finished', retired: 'Retired', dropped: 'Dropped', backlog: 'To play' };
/** Où on en est d'un jeu, dans la langue courante. */
export const progressLabel = (p: Progress) => (fr() ? PROGRESS_FR : PROGRESS_EN)[p];
export const themeLabel = (t: string) => (fr() ? THEMES[t] : THEMES_EN[t]) ?? t;

const BY_ID = new Map(PLATFORMS.map((p) => [p.id as PlatformId, p]));
const BY_ID_EN = new Map(PLATFORMS.map((p) => [p.id as PlatformId, { ...p, ...PLATFORMS_EN[p.id as PlatformId] }]));
/** La plateforme, avec son nom dans la langue courante. */
export const platformOf = (id: PlatformId) => (fr() ? BY_ID : BY_ID_EN).get(id)!;
export const platformLabel = (id: PlatformId) => platformOf(id).name;

/** 8 plutôt que 8,0 ; 7,5 en français, 7.5 en anglais. */
export const formatRating = (r: number) => (Number.isInteger(r) ? String(r) : fr() ? r.toFixed(1).replace('.', ',') : r.toFixed(1));
export const yearOf = (ms: number | null) => (ms === null ? null : new Date(ms).getUTCFullYear());
export function formatPlaytime(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.round(minutes / 60);
  return `${h.toLocaleString(locale())} h`;
}
