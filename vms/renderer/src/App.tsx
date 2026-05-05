import * as React from 'react';
import type { AnyBlock, SiteConfig } from '../../../shared/blocks';
import { Navigation } from './blocks/Navigation';
import { Hero } from './blocks/Hero';
import { TextImage } from './blocks/TextImage';
import { Documents } from './blocks/Documents';
import { Footer } from './blocks/Footer';
import { Activity } from './blocks/Activity';
import { News } from './blocks/News';
import { Contacts } from './blocks/Contacts';
import { Accordion } from './blocks/Accordion';
import { Table } from './blocks/Table';
import { Divider } from './blocks/Divider';
import { Stats } from './blocks/Stats';
import { Team } from './blocks/Team';
import { Gallery } from './blocks/Gallery';
import { Logos } from './blocks/Logos';
import { Cta } from './blocks/Cta';
import { Schedule } from './blocks/Schedule';
import { Embed } from './blocks/Embed';
import { I18nContext, resolveLanguages, type I18nContextValue } from './i18n';

// Re-export for blocks / callers that previously imported the hook from here.
// The canonical source is `./i18n` — keep this export for back-compat.
export { useI18n, I18nContext } from './i18n';
export type { I18nContextValue } from './i18n';

interface AppProps {
  config: SiteConfig;
  assetUrl: (ref?: string) => string | undefined;
  /** Stage 3d — BCP-47 code to render this pass with. Defaults to
   *  `site.default_language` (or the first entry in `site.languages`, or
   *  'en') when omitted. Callers wanting one HTML file per language invoke
   *  the renderer once per language code. */
  lang?: string;
}

function renderBlock(
  block: AnyBlock,
  slug: string,
  assetUrl: AppProps['assetUrl'],
): React.ReactElement | null {
  switch (block.type) {
    case 'navigation': return <Navigation key={block.id} block={block} assetUrl={assetUrl} slug={slug} />;
    case 'hero':       return <Hero       key={block.id} block={block} assetUrl={assetUrl} />;
    case 'text_image': return <TextImage  key={block.id} block={block} assetUrl={assetUrl} />;
    case 'documents':  return <Documents  key={block.id} block={block} slug={slug} />;
    case 'footer':     return <Footer     key={block.id} block={block} />;
    case 'activity':   return <Activity   key={block.id} block={block} assetUrl={assetUrl} />;
    case 'news':       return <News       key={block.id} block={block} />;
    case 'contacts':   return <Contacts   key={block.id} block={block} />;
    case 'accordion':  return <Accordion  key={block.id} block={block} />;
    case 'table':      return <Table      key={block.id} block={block} />;
    case 'divider':    return <Divider    key={block.id} block={block} />;
    // Stage 3c — additive block types. Unknown `type` values (e.g. a future
    // schema revision rolled out before a host updates) fall through to null
    // per §12.3: "unknown types are skipped in the renderer for now."
    case 'stats':      return <Stats      key={block.id} block={block} />;
    case 'team':       return <Team       key={block.id} block={block} assetUrl={assetUrl} />;
    case 'gallery':    return <Gallery    key={block.id} block={block} assetUrl={assetUrl} />;
    case 'logos':      return <Logos      key={block.id} block={block} assetUrl={assetUrl} />;
    case 'cta':        return <Cta        key={block.id} block={block} />;
    case 'schedule':   return <Schedule   key={block.id} block={block} />;
    case 'embed':      return <Embed      key={block.id} block={block} />;
    default:
      // Unknown block type — skip. See stage-3c back-compat note above.
      return null;
  }
}

export function App({ config, assetUrl, lang }: AppProps): React.ReactElement {
  const { languages, defaultLanguage } = resolveLanguages(config);
  const activeLang = lang && languages.includes(lang) ? lang : defaultLanguage;
  const blocks = [...config.blocks]
    .filter((b) => b.visible !== false)
    .sort((a, b) => a.order - b.order);
  const ctx: I18nContextValue = {
    lang: activeLang,
    fallback: defaultLanguage,
    languages,
  };
  return (
    <I18nContext.Provider value={ctx}>
      <a id="top" />
      {blocks.map((b) => renderBlock(b, config.slug, assetUrl))}
    </I18nContext.Provider>
  );
}
