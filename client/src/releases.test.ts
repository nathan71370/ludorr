import { describe, expect, test } from 'vitest';
import { releaseDay, until, upcomingWishes } from './releases.ts';
import type { Wish } from './types.ts';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-13T10:00:00Z');
const wish = (name: string, releaseDate: number | null, mine = true): Wish =>
  ({ game: { id: 1, igdbId: null, name, coverImageId: null, releaseDate, genres: [], themes: [], modes: [], summary: null }, mine, iOwn: false, wantedBy: [], ownedBy: [], createdAt: 0 }) as Wish;

describe('upcoming releases', () => {
  test('only my wishes that are not out yet, the soonest first', () => {
    const list = [wish('Later', NOW + 90 * DAY), wish('Out', NOW - DAY), wish('No date', null), wish('Theirs', NOW + DAY, false), wish('Soon', NOW + 2 * DAY)];
    expect(upcomingWishes(list, NOW).map((w) => w.game.name)).toEqual(['Soon', 'Later']);
  });
  test('the day of release, in the asked language', () => {
    expect(releaseDay(Date.UTC(2027, 2, 12), 'fr-FR')).toBe('12 mars 2027');
    expect(releaseDay(Date.UTC(2027, 2, 12), 'en-GB')).toBe('12 March 2027');
  });
  test('how long until then, in calendar days', () => {
    expect(until(Date.parse('2026-12-14T00:00:00Z'), NOW, 'fr-FR')).toBe('demain');
    expect(until(Date.parse('2026-12-13T23:00:00Z'), NOW, 'en-GB')).toBe('today');
    expect(until(NOW + 12 * DAY, NOW, 'en-GB')).toBe('in 12 days');
    expect(until(NOW + 21 * DAY, NOW, 'fr-FR')).toBe('dans 3 semaines');
    expect(until(NOW + 92 * DAY, NOW, 'en-GB')).toBe('in 3 months');
    expect(until(NOW + 730 * DAY, NOW, 'fr-FR')).toBe('dans 2 ans');
  });
});
