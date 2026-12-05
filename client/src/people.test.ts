import { describe, expect, test } from 'vitest';
import { ago, listNames } from './people.ts';

const H = 3_600_000;

describe('noms et dates relatives', () => {
  test('liste de prénoms dans la langue demandée', () => {
    expect(listNames(['Alice', 'Bob', 'Chloé'], 'fr-FR')).toBe('Alice, Bob et Chloé');
    expect(listNames(['Alice', 'Bob'], 'en-GB')).toBe('Alice and Bob');
  });
  test('il y a… : la plus grande unité entière', () => {
    expect(ago(0, 30_000, 'fr-FR')).toBe('maintenant');
    expect(ago(0, 3 * H, 'fr-FR')).toBe('il y a 3 heures');
    expect(ago(0, 24 * H, 'fr-FR')).toBe('hier');
    expect(ago(0, 20 * 24 * H, 'fr-FR')).toBe('il y a 2 semaines');
    expect(ago(0, 5 * 24 * H, 'en-GB')).toBe('5 days ago');
  });
});
