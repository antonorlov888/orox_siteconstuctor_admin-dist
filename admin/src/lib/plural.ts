/**
 * v0.0.130 — tiny CLDR-style plural picker for the admin UI.
 *
 * Russian needs three cardinal forms (one / few / many); English needs two
 * (one / other) but we expose the same three slots and map English's other →
 * few/many onto the same string. No external dep — keeps the bundle lean.
 *
 * Usage:
 *   const fmt = pickPlural(n, {
 *     one:  s.blockEditor.summary_items_one,
 *     few:  s.blockEditor.summary_items_few,
 *     many: s.blockEditor.summary_items_many,
 *   });
 *   return fmt.replace('{n}', String(n));
 */
export type PluralLocale = 'en' | 'ru';

export interface PluralForms {
  one: string;
  few: string;
  many: string;
}

/**
 * Resolve the CLDR plural category for `n` under `locale`. We only support
 * cardinal counts; ordinals would need a different rule set.
 *
 * Russian rules (CLDR):
 *   one:  n%10 === 1 && n%100 !== 11
 *   few:  n%10 in 2..4 && (n%100 < 10 || n%100 >= 20)
 *   many: otherwise (incl. 0 / fractions)
 *
 * English rules (CLDR):
 *   one:  n === 1
 *   other: everything else  → mapped to "many" slot here
 */
export function pluralCategory(n: number, locale: PluralLocale): keyof PluralForms {
  if (locale === 'ru') {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'one';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'few';
    return 'many';
  }
  // English
  return n === 1 ? 'one' : 'many';
}

export function pickPlural(n: number, forms: PluralForms, locale: PluralLocale = 'en'): string {
  return forms[pluralCategory(n, locale)];
}

/**
 * Locale-aware uptime formatter — replaces the legacy `${days}d ${hours}h`
 * style strings with translatable templates from the i18n bundle. Each
 * template carries a `{n}` placeholder. Returns the same compact "Nd Mh" or
 * "Nh Mm" / "Nm" / "Ns" shape the original code produced.
 */
export interface UptimeFormatStrings {
  day: string;
  hour: string;
  minute: string;
  second: string;
}

export function formatUptime(seconds: number, t: UptimeFormatStrings): string {
  const sub = (tpl: string, n: number): string => tpl.replace('{n}', String(n));
  if (seconds < 60) return sub(t.second, seconds);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${sub(t.day, days)} ${sub(t.hour, hours)}`;
  if (hours > 0) return `${sub(t.hour, hours)} ${sub(t.minute, mins)}`;
  return sub(t.minute, mins);
}
