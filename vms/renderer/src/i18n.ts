// Stage 3d — content i18n helpers used by every renderer block.
//
// `pickLocale` chooses the right branch of a LocalizedText. It's deliberately
// forgiving so existing sites (plain strings) keep rendering identically:
//
//   pickLocale('Hello', 'ru', 'en')       === 'Hello'      // plain string, unchanged
//   pickLocale({en:'Hi', ru:'Привет'}, 'ru', 'en') === 'Привет'
//   pickLocale({en:'Hi'}, 'ru', 'en')     === 'Hi'         // fallback to default
//   pickLocale({}, 'ru', 'en')            === ''
//   pickLocale(undefined, 'ru', 'en')     === ''
//
// Anything that isn't a string or a plain object reduces to empty string.
// Renderer callers always get a string out, never an object.

import * as React from 'react';
import type { LocalizedText, SiteConfig } from '../../../shared/blocks';

// Stage 3d — context threaded from App → block renderers so each block can
// pick the right branch of a LocalizedText without wiring `lang`/`fallback`
// through explicit props. Lives in this module (not App.tsx) so block
// files can import it without creating a circular import with App.tsx.
export interface I18nContextValue {
  lang: string;
  fallback: string;
  languages: string[];
}

export const I18nContext = React.createContext<I18nContextValue>({
  lang: 'en',
  fallback: 'en',
  languages: ['en'],
});

export function useI18n(): I18nContextValue {
  return React.useContext(I18nContext);
}

/**
 * Decode the five HTML entities admin authoring surfaces can accidentally
 * round-trip into a stored value (`&amp;`, `&lt;`, `&gt;`, `&quot;`,
 * `&#39;`/`&apos;`). React + JSX always re-encodes on emit, so a stored
 * string of `Office &amp; Events` would otherwise reach the browser as
 * literal `Office &amp; Events`. Decoding once before render is symmetric:
 * a clean string is unaffected (no entities present), and a pre-encoded
 * string drops back to its plain form before React encodes it exactly once.
 *
 * Order matters — `&amp;` must be decoded LAST so we don't double-decode
 * a stored sequence like `&amp;lt;` (which an author may have typed
 * deliberately to mean "the literal characters &lt;").
 */
function decodeBasicEntitiesOnce(s: string): string {
  if (!s || s.indexOf('&') === -1) return s;
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function pickLocale(
  field: LocalizedText | undefined | null,
  lang: string,
  fallback: string,
): string {
  const raw = pickLocaleRaw(field, lang, fallback);
  return decodeBasicEntitiesOnce(raw);
}

/** Untransformed pick — exported for the rare case where the caller needs
 *  the stored string verbatim (e.g. dumping into a JSON manifest that will
 *  be re-parsed by another tool). Render paths should always use
 *  `pickLocale` so React's auto-encode stays balanced. */
export function pickLocaleRaw(
  field: LocalizedText | undefined | null,
  lang: string,
  fallback: string,
): string {
  if (field == null) return '';
  if (typeof field === 'string') return field;
  if (typeof field !== 'object') return '';
  const map = field as Record<string, unknown>;
  const direct = map[lang];
  if (typeof direct === 'string' && direct.length > 0) return direct;
  const fb = map[fallback];
  if (typeof fb === 'string' && fb.length > 0) return fb;
  for (const v of Object.values(map)) {
    if (typeof v === 'string' && v.length > 0) return v;
  }
  return '';
}

/**
 * Resolve which BCP-47 codes this site is authored in and which is the
 * default. Returns sensible defaults for legacy configs (no `languages`
 * field) so the renderer can always ask a concrete (lang, fallback) pair.
 *
 *   - `languages` empty / absent → ['en']
 *   - `default_language` absent   → first entry, or 'en'
 */
export function resolveLanguages(config: Pick<SiteConfig, 'languages' | 'default_language'>): {
  languages: string[];
  defaultLanguage: string;
} {
  const langs = Array.isArray(config.languages) ? config.languages.filter((l) => typeof l === 'string' && l.length > 0) : [];
  if (langs.length === 0) {
    const single = typeof config.default_language === 'string' && config.default_language.length > 0 ? config.default_language : 'en';
    return { languages: [single], defaultLanguage: single };
  }
  const def = typeof config.default_language === 'string' && langs.includes(config.default_language) ? config.default_language : langs[0];
  return { languages: langs, defaultLanguage: def };
}
