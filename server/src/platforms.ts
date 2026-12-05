export type PlatformFamily = 'pc' | 'xbox' | 'playstation' | 'nintendo' | 'sega' | 'vr' | 'mobile' | 'other';

// L'ordre de cette liste est celui de l'affichage partout : logos sur les jaquettes, filtres, choix à l'ajout.
export const PLATFORMS = [
  { id: 'steam', name: 'Steam', short: 'Steam', family: 'pc' },
  { id: 'epic', name: 'Epic Games', short: 'Epic', family: 'pc' },
  { id: 'battlenet', name: 'Battle.net', short: 'B.net', family: 'pc' },
  { id: 'xbox_pc', name: 'Xbox (PC)', short: 'Xbox PC', family: 'pc' },
  { id: 'pc_other', name: 'PC (autre)', short: 'PC', family: 'pc' },
  { id: 'xbox_series', name: 'Xbox Series X|S', short: 'Xbox Series', family: 'xbox' },
  { id: 'xbox_one', name: 'Xbox One', short: 'Xbox One', family: 'xbox' },
  { id: 'xbox_360', name: 'Xbox 360', short: 'Xbox 360', family: 'xbox' },
  { id: 'xbox', name: 'Xbox (première)', short: 'Xbox', family: 'xbox' },
  { id: 'ps5', name: 'PlayStation 5', short: 'PS5', family: 'playstation' },
  { id: 'ps4', name: 'PlayStation 4', short: 'PS4', family: 'playstation' },
  { id: 'ps3', name: 'PlayStation 3', short: 'PS3', family: 'playstation' },
  { id: 'ps2', name: 'PlayStation 2', short: 'PS2', family: 'playstation' },
  { id: 'ps1', name: 'PlayStation', short: 'PS1', family: 'playstation' },
  { id: 'ps_vita', name: 'PS Vita', short: 'PS Vita', family: 'playstation' },
  { id: 'psp', name: 'PSP', short: 'PSP', family: 'playstation' },
  { id: 'psp_go', name: 'PSP Go', short: 'PSP Go', family: 'playstation' },
  { id: 'switch2', name: 'Nintendo Switch 2', short: 'Switch 2', family: 'nintendo' },
  { id: 'switch', name: 'Nintendo Switch', short: 'Switch', family: 'nintendo' },
  { id: 'wii_u', name: 'Wii U', short: 'Wii U', family: 'nintendo' },
  { id: 'wii', name: 'Wii', short: 'Wii', family: 'nintendo' },
  { id: 'gamecube', name: 'GameCube', short: 'GameCube', family: 'nintendo' },
  { id: 'n64', name: 'Nintendo 64', short: 'N64', family: 'nintendo' },
  { id: 'snes', name: 'Super Nintendo', short: 'SNES', family: 'nintendo' },
  { id: 'nes', name: 'NES', short: 'NES', family: 'nintendo' },
  { id: 'n3ds', name: 'Nintendo 3DS', short: '3DS', family: 'nintendo' },
  { id: 'dsi', name: 'Nintendo DSi', short: 'DSi', family: 'nintendo' },
  { id: 'ds', name: 'Nintendo DS', short: 'DS', family: 'nintendo' },
  { id: 'gba', name: 'Game Boy Advance', short: 'GBA', family: 'nintendo' },
  { id: 'gbc', name: 'Game Boy Color', short: 'GBC', family: 'nintendo' },
  { id: 'gb', name: 'Game Boy', short: 'Game Boy', family: 'nintendo' },
  { id: 'dreamcast', name: 'Dreamcast', short: 'Dreamcast', family: 'sega' },
  { id: 'saturn', name: 'Saturn', short: 'Saturn', family: 'sega' },
  { id: 'megadrive', name: 'Mega Drive', short: 'Mega Drive', family: 'sega' },
  { id: 'master_system', name: 'Master System', short: 'Master System', family: 'sega' },
  { id: 'game_gear', name: 'Game Gear', short: 'Game Gear', family: 'sega' },
  { id: 'atari', name: 'Atari', short: 'Atari', family: 'other' },
  { id: 'quest', name: 'Meta Quest', short: 'Quest', family: 'vr' },
  { id: 'ios', name: 'iOS', short: 'iOS', family: 'mobile' },
  { id: 'android', name: 'Android', short: 'Android', family: 'mobile' },
  { id: 'other', name: 'Autre machine', short: 'Autre', family: 'other' },
] as const satisfies readonly { id: string; name: string; short: string; family: PlatformFamily }[];

export type PlatformId = (typeof PLATFORMS)[number]['id'];

// Boutiques et machines où un jeu n'existe qu'en téléchargement : pas de case « physique ».
const DIGITAL_ONLY = new Set<string>(['steam', 'epic', 'battlenet', 'xbox_pc', 'quest', 'ios', 'android']);
export const canBePhysical = (id: string): boolean => !DIGITAL_ONLY.has(id);

const IDS = new Set<string>(PLATFORMS.map((p) => p.id));
export const isPlatform = (v: unknown): v is PlatformId => typeof v === 'string' && IDS.has(v);
