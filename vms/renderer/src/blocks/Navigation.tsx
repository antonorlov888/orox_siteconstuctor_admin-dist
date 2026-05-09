import * as React from 'react';
import type { NavigationBlock } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

interface Props {
  block: NavigationBlock;
  assetUrl: (ref?: string) => string | undefined;
  slug: string;
}

/**
 * Stage 3d — when the site declares `languages.length > 1`, emit a small
 * right-aligned list of language chips. Each chip is an `<a>` pointing at
 * the current page with `?lang=<code>` so visitors can switch without JS.
 *
 * The active language has an extra `.ff-nav-lang-active` class so themes
 * can style the current choice distinctly.
 */
function LanguageSwitcher({ languages, lang }: { languages: string[]; lang: string }): React.ReactElement | null {
  if (languages.length <= 1) return null;
  return (
    <ul className="ff-nav-lang" aria-label="Language">
      {languages.map((code) => {
        const label = code.toUpperCase();
        const isActive = code === lang;
        // Relative href keeps path (+hash) intact; only replaces the query
        // string so `/site/<slug>/?lang=<code>` resolves unambiguously from
        // any page on the site.
        const href = `?lang=${encodeURIComponent(code)}`;
        return (
          <li key={code}>
            <a
              className={`ff-nav-lang-chip${isActive ? ' ff-nav-lang-active' : ''}`}
              href={href}
              hrefLang={code}
              aria-current={isActive ? 'true' : undefined}
            >
              {label}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export function Navigation({ block, assetUrl }: Props): React.ReactElement {
  const { lang, fallback, languages } = useI18n();
  const logo = assetUrl(block.logo_ref);
  const title = pickLocale(block.title, lang, fallback);
  return (
    <nav
      id={block.anchor_id}
      className={`ff-block ff-navigation ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-nav-inner">
        <a className="ff-nav-brand" href="#top">
          {logo ? <img src={logo} alt={title} className="ff-nav-logo" /> : null}
          <span className="ff-nav-title">{title}</span>
        </a>
        <ul className="ff-nav-menu">
          {block.menu.map((m, i) => (
            <li key={i}><a href={m.url ?? `#${m.anchor}`}>{pickLocale(m.label, lang, fallback)}</a></li>
          ))}
        </ul>
        {block.phone ? <a className="ff-nav-phone" href={`tel:${block.phone}`}>{block.phone}</a> : null}
        <LanguageSwitcher languages={languages} lang={lang} />
      </div>
    </nav>
  );
}
