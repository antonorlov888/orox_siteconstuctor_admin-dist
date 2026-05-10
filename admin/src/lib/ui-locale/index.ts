/**
 * Admin-UI chrome localisation.
 *
 * Separate from `@/lib/i18n` (which is per-site CONTENT localisation for the
 * block editors). This module translates the admin panel's own menus,
 * headings, forms, and button text.
 *
 * Light approach — no ICU format, no runtime template engine. Every string
 * is a flat key on a typed `UIStrings` record and picked per-locale at
 * render time. The cookie `ff-admin-locale` persists the operator's choice
 * (read server-side via next/headers, set client-side via document.cookie).
 *
 * Adding a language:
 *   1. Create admin/src/lib/ui-locale/<code>.ts implementing the full UIStrings type.
 *   2. Register the code in the STRINGS map below.
 *   3. Extend the UILocale union and the switcher option list in Switcher.tsx.
 */

import { cookies } from 'next/headers';
import en from './en';
import ru from './ru';
import type { UIStrings } from './types';

export type { UIStrings } from './types';

export type UILocale = 'en' | 'ru';

export const COOKIE_NAME = 'ff-admin-locale';

const STRINGS: Record<UILocale, UIStrings> = { en, ru };

export function getStrings(locale: UILocale): UIStrings {
  return STRINGS[locale] ?? STRINGS.en;
}

/** Server-only: read the cookie-backed locale, default `en`. */
export async function getUILocale(): Promise<UILocale> {
  const jar = await cookies();
  const c = jar.get(COOKIE_NAME)?.value;
  return c === 'ru' ? 'ru' : 'en';
}

/**
 * Bundle: locale + strings pre-resolved. Server components pass this to
 * client components as a single prop so we don't re-read cookies on the
 * client.
 */
export interface LocaleBundle {
  locale: UILocale;
  s: UIStrings;
}

export async function getLocaleBundle(): Promise<LocaleBundle> {
  const locale = await getUILocale();
  return { locale, s: getStrings(locale) };
}
