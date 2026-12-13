import { locale } from './i18n.ts';
import type { Wish } from './types.ts';

const DAY = 86_400_000;

/** My wishes that are not out yet, the soonest first. A game without a date is not one of them. */
export function upcomingWishes(list: Wish[], now: number): Wish[] {
  return list
    .filter((w) => w.mine && w.game.releaseDate !== null && w.game.releaseDate > now)
    .sort((a, b) => a.game.releaseDate! - b.game.releaseDate! || a.game.name.localeCompare(b.game.name));
}

/** "12 March 2027": release dates are days, kept at midnight UTC. */
export const releaseDay = (at: number, loc = locale()): string =>
  new Date(at).toLocaleDateString(loc, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "tomorrow", "in 12 days", "in 3 months": the largest whole unit, counted in calendar days. */
export function until(at: number, now: number, loc = locale()): string {
  const days = Math.max(0, Math.floor(at / DAY) - Math.floor(now / DAY));
  const rtf = new Intl.RelativeTimeFormat(loc, { numeric: 'auto' });
  if (days < 14) return rtf.format(days, 'day');
  if (days < 61) return rtf.format(Math.round(days / 7), 'week');
  if (days < 365) return rtf.format(Math.round(days / 30.44), 'month');
  return rtf.format(Math.round(days / 365.25), 'year');
}
