import { locale } from './i18n.ts';

/** « Alice, Bob et Chloé » dans la langue courante. */
export const listNames = (names: string[], loc = locale()): string => new Intl.ListFormat(loc, { type: 'conjunction' }).format(names);

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [['year', 365 * 86_400_000], ['month', 30 * 86_400_000], ['week', 7 * 86_400_000], ['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000]];
/** « il y a 3 jours », « hier », « à l'instant ». */
export function ago(at: number, now: number, loc = locale()): string {
  const f = new Intl.RelativeTimeFormat(loc, { numeric: 'auto' });
  const d = Math.max(0, now - at);
  for (const [unit, ms] of STEPS) if (d >= ms) return f.format(-Math.floor(d / ms), unit);
  return f.format(0, 'second');
}
