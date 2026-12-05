import { PLATFORMS, type PlatformId } from './types.ts';

/**
 * Les plateformes à proposer d'abord pour un jeu, d'après celles où la base de jeux le dit sorti.
 * La base ne distingue pas les boutiques PC : s'il est sorti sur PC, elles sont toutes proposées, en tête.
 * Un jeu jamais sorti sur PC ne les propose pas. Sans indication, rien n'est mis en avant.
 */
export function likelyPlatforms(hints: PlatformId[], chosen: PlatformId[]): PlatformId[] {
  if (!hints.length) return [];
  const onPc = hints.includes('pc_other');
  return PLATFORMS.filter((p) => hints.includes(p.id as PlatformId) || (onPc && p.family === 'pc') || chosen.includes(p.id as PlatformId)).map((p) => p.id as PlatformId);
}
