import { describe, expect, test } from 'vitest';
import { likelyPlatforms } from './platformPick.ts';

describe('plateformes proposées à l’ajout', () => {
  test('un jeu console : seulement les machines où il est sorti, sans les boutiques PC', () => {
    expect(new Set(likelyPlatforms(['switch', 'wii_u'], []))).toEqual(new Set(['switch', 'wii_u']));
    expect(likelyPlatforms(['switch', 'wii_u'], [])).toHaveLength(2);
    expect(likelyPlatforms(['switch', 'wii_u'], [])).not.toContain('steam');
  });
  test('un jeu sorti sur PC : les boutiques PC d’abord, puis ses consoles', () => {
    expect(likelyPlatforms(['ps5', 'pc_other'], [])).toEqual(['steam', 'epic', 'battlenet', 'xbox_pc', 'pc_other', 'ps5']);
  });
  test('une plateforme déjà cochée reste visible', () => {
    expect(likelyPlatforms(['switch'], ['steam'])).toEqual(['steam', 'switch']);
  });
  test('sans indication, rien n’est mis en avant', () => {
    expect(likelyPlatforms([], [])).toEqual([]);
  });
});
