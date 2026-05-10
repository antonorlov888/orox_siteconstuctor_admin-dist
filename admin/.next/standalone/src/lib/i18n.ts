// Stage 3d — admin-side i18n helpers for the block editors.
//
// These mirror the renderer's `pickLocale` semantics but also provide write
// helpers that the block editors use to assign back into a LocalizedText
// field. Every field that the user can author is widened to `LocalizedText`
// in the canonical schema — these helpers make the refactor mechanical:
//
//   const {value, setValue} = useLocalizedField(block.title, locale, (next) => onChange({...block, title: next}));
//
// Behaviour highlights:
//
//   * If `field` is a plain string and the active locale === default, we
//     write the new string back as a plain string — which means
//     single-language sites (one entry in `site.languages`) never see their
//     `.title` mutate into a `{en: '...'}` object. Round-trip stable.
//
//   * If the site has multiple languages, the first write for a given
//     locale widens the field into an object, preserving the old plain
//     string under the default-language key.
//
// The LocaleContext is consumed by `useLocalizedField` so child components
// don't have to thread the active locale manually.

'use client';

import { createContext, useContext, useCallback } from 'react';
import type { LocalizedText } from '@/types/blocks';

export interface LocaleContextValue {
  /** BCP-47 code being edited right now. */
  locale: string;
  /** Default language of the site. Used for round-trip-stable plain-string
   *  writes when the site is single-language. */
  defaultLocale: string;
  /** Full site language list. Single-entry = single-language site (editor
   *  treats every field as a plain string). */
  languages: string[];
}

// Sensible defaults for single-language sites — i.e. every pre-3d site. The
// SiteEditor overrides the provider when the site declares `languages`.
export const LocaleContext = createContext<LocaleContextValue>({
  locale: 'en',
  defaultLocale: 'en',
  languages: ['en'],
});

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}

/**
 * Read the current locale's branch of a LocalizedText field. Symmetric
 * with the renderer's `pickLocale` helper — callers use this for display
 * inside `<input value={...}>` etc.
 *
 *   * plain string      → unchanged
 *   * map[locale]       → that entry
 *   * map[defaultLocale]→ fallback
 *   * first non-empty   → last resort
 *   * empty             → ''
 */
export function getLocaleText(
  field: LocalizedText | undefined | null,
  locale: string,
  defaultLocale: string,
): string {
  if (field == null) return '';
  if (typeof field === 'string') return field;
  if (typeof field !== 'object') return '';
  const map = field as Record<string, unknown>;
  const direct = map[locale];
  if (typeof direct === 'string') return direct;
  const fb = map[defaultLocale];
  if (typeof fb === 'string') return fb;
  for (const v of Object.values(map)) {
    if (typeof v === 'string' && v.length > 0) return v;
  }
  return '';
}

/**
 * Write a new value for the active locale back into a LocalizedText.
 *
 * Rules:
 *   * Single-language site (`languages.length <= 1`): emit a plain string.
 *     Never widens to an object — pre-3d configs keep their on-disk shape
 *     byte-for-byte through save/load.
 *   * Multi-language site, plain-string field currently: first widen the
 *     existing string into `{ [defaultLocale]: existing }`, then set the
 *     new locale's entry. This preserves the author's first-language copy
 *     when they start translating.
 *   * Multi-language site, object field currently: merge the new locale's
 *     entry into the existing map.
 *
 * Empty strings are stored as `''` (not deleted) so a user blanking a
 * translation doesn't silently fall back to another language's text.
 */
export function setLocaleText(
  field: LocalizedText | undefined | null,
  locale: string,
  defaultLocale: string,
  languages: string[],
  next: string,
): LocalizedText {
  const isSingleLang = languages.length <= 1;
  if (isSingleLang) {
    // Keep it a plain string — the site has no other languages.
    return next;
  }
  if (field == null || typeof field === 'string') {
    // Widen: preserve the old plain string under defaultLocale unless the
    // user is already editing defaultLocale, in which case the new value
    // is the one we keep.
    const existing = typeof field === 'string' ? field : '';
    if (locale === defaultLocale) {
      return { [defaultLocale]: next };
    }
    return { [defaultLocale]: existing, [locale]: next };
  }
  if (typeof field === 'object') {
    return { ...(field as Record<string, string>), [locale]: next };
  }
  // Unreachable; fall back to a plain string.
  return next;
}

/**
 * React hook sugar for a single LocalizedText field. Returns the current
 * locale's string and an `onChange(next)` that writes it back via a caller-
 * supplied setter.
 *
 *   const title = useLocalizedField(block.title, (next) => onChange({...block, title: next}));
 *   <input value={title.value} onChange={(e) => title.onChange(e.target.value)} />
 */
export function useLocalizedField(
  field: LocalizedText | undefined | null,
  setField: (next: LocalizedText) => void,
): { value: string; onChange: (next: string) => void } {
  const { locale, defaultLocale, languages } = useLocale();
  const value = getLocaleText(field, locale, defaultLocale);
  const onChange = useCallback(
    (nextStr: string) => {
      const widened = setLocaleText(field, locale, defaultLocale, languages, nextStr);
      setField(widened);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [field, locale, defaultLocale, languages.join(','), setField],
  );
  return { value, onChange };
}

/**
 * Lightweight helper for places that don't want to hook (e.g. inside a
 * mapping over rows). Returns a pair of functions bound to the active
 * locale.
 */
export function useLocaleHelpers(): {
  get: (field: LocalizedText | undefined | null) => string;
  set: (field: LocalizedText | undefined | null, next: string) => LocalizedText;
} {
  const { locale, defaultLocale, languages } = useLocale();
  const get = useCallback(
    (field: LocalizedText | undefined | null): string =>
      getLocaleText(field, locale, defaultLocale),
    [locale, defaultLocale],
  );
  const set = useCallback(
    (field: LocalizedText | undefined | null, next: string): LocalizedText =>
      setLocaleText(field, locale, defaultLocale, languages, next),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, defaultLocale, languages.join(',')],
  );
  return { get, set };
}
