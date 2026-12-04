import { PLATFORMS, type PlatformId } from './types.ts';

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

export const ALL_GENRES = Object.keys(GENRES);
export const ALL_MODES = Object.keys(MODES);
export const genreLabel = (g: string) => GENRES[g] ?? g;
export const modeLabel = (m: string) => MODES[m] ?? m;
export const themeLabel = (t: string) => THEMES[t] ?? t;

const BY_ID = new Map(PLATFORMS.map((p) => [p.id as PlatformId, p]));
export const platformOf = (id: PlatformId) => BY_ID.get(id)!;
export const platformLabel = (id: PlatformId) => platformOf(id).name;

/** 7,5 plutôt que 7.5 ; 8 plutôt que 8,0. */
export const formatRating = (r: number) => (Number.isInteger(r) ? String(r) : r.toFixed(1).replace('.', ','));
export const yearOf = (ms: number | null) => (ms === null ? null : new Date(ms).getUTCFullYear());
export function formatPlaytime(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.round(minutes / 60);
  return `${h.toLocaleString('fr-FR')} h`;
}
