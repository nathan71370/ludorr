// French or English. The choice is kept on the device; with no choice, the device language decides (see Inkrr).
// Each screen file carries its own texts: `const M = msgs({…French…}, {…English…})`, read with `tr(M)`.
// The whole app remounts when the language changes (see App), so `tr` is read during render with no subscription.
import { createLang, resolveLang, type Lang } from '@azrodorza/inkrr';
import { useLang as useStoredLang } from '@azrodorza/inkrr/react';

export { resolveLang };
export type { Lang };
/** The language store (key `ludorr-lang`), shared with the header button. */
export const lang = createLang('ludorr');

type Text = string | ((...args: never[]) => string);
type Same<T> = { [K in keyof T]: T[K] extends (...args: infer A) => string ? (...args: A) => string : string };
export type Messages<T> = { fr: T; en: Same<T> };

/** The texts of one file in both languages: English must have the same keys as French. */
export const msgs = <T extends Record<string, Text>>(fr: T, en: Same<T>): Messages<T> => ({ fr, en });

export const getLang = (): Lang => lang.get();
export const setLang = (next: Lang): void => lang.set(next);
export const useLang = (): Lang => useStoredLang(lang);

/** The texts in the current language. */
export const tr = <T,>(m: Messages<T>): T => m[lang.get()] as T;
/** For dates and numbers. */
export const locale = (): string => (lang.get() === 'fr' ? 'fr-FR' : 'en-GB');
