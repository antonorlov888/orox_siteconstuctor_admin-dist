'use client';

import type { AnyBlock, LocalizedText, Padding } from '@/types/blocks';
import { getLocaleText } from '@/lib/i18n';
import { pickPlural, type PluralLocale } from '@/lib/plural';
import type { UIStrings } from '@/lib/ui-locale/types';
import NavigationEditor from './Navigation';
import HeroEditor from './Hero';
import TextImageEditor from './TextImage';
import DocumentsEditor from './Documents';
import FooterEditor from './Footer';
import ActivityEditor from './Activity';
import QAEditor from './QA';
import CapitalEditor from './Capital';
import NewsEditor from './News';
import ContactsEditor from './Contacts';
import AccordionEditor from './Accordion';
import TableEditor from './Table';
import DividerEditor from './Divider';
import StatsEditor from './Stats';
import TeamEditor from './Team';
import GalleryEditor from './Gallery';
import LogosEditor from './Logos';
import CtaEditor from './Cta';
import ScheduleEditor from './Schedule';
import EmbedEditor from './Embed';
import LoginEditor from './Login';

/**
 * v0.0.120 — short alias for the BlockEditor i18n bundle. Threaded as
 * `strings` prop into every block-editor component (server → SiteEditor →
 * dispatcher → leaf editor). Server components resolve via getLocaleBundle
 * once and pass the sub-slice down.
 */
export type BlockEditorStrings = UIStrings['blockEditor'];

export type BlockType = AnyBlock['type'];

/**
 * Every block type known to the editor. `DEPRECATED_BLOCK_TYPES` is a
 * subset that is still rendered (so existing sites keep working) but is
 * hidden from the "+ add block" picker. `ADDABLE_BLOCK_TYPES` is the list
 * the add menu iterates over.
 */
export const BLOCK_TYPES: BlockType[] = [
  'navigation',
  'hero',
  'text_image',
  'documents',
  'footer',
  'activity',
  'news',
  'contacts',
  'accordion',
  'table',
  'divider',
  // Stage 3c additions
  'stats',
  'team',
  'gallery',
  'logos',
  'cta',
  'schedule',
  // Phase 2 + 3 additions
  'qa',
  'capital',
  'embed',
];

/**
 * Stage 3c — `text_image` is superseded by Text Section (`activity`) with
 * layout = image-left / image-right. Kept in BLOCK_TYPES so we still
 * render/edit existing blocks, but hidden from the "+ add block" menu
 * so new sites use the consolidated editor.
 */
export const DEPRECATED_BLOCK_TYPES: ReadonlySet<BlockType> = new Set<BlockType>(['text_image']);
export const ADDABLE_BLOCK_TYPES: BlockType[] = BLOCK_TYPES.filter(
  (t) => !DEPRECATED_BLOCK_TYPES.has(t),
);

/**
 * Human-facing metadata for each block type. Used in the editor's "+ add"
 * picker, block header cards, and anywhere else we need a presentable name.
 */
export interface BlockTypeMeta {
  type: BlockType;
  label: string;        // short friendly name
  icon: string;         // single-char visual cue
  description: string;  // one-line
}

// Icons are visual cues, not text — kept here so they aren't duplicated
// between the i18n bundles and so the renderer has a single source of
// truth. NEVER rename a key here — schema `type` IDs (navigation / hero /
// …) stay stable for back-compat with every deployed config.
const BLOCK_TYPE_ICONS: Record<BlockType, string> = {
  navigation: '☰',
  hero:       '★',
  text_image: '▤',
  documents:  '📄',
  footer:     '▭',
  activity:   '●',
  news:       '📰',
  contacts:   '✉',
  accordion:  '▾',
  table:      '⊞',
  divider:    '—',
  stats:      '◆',
  team:       '◉',
  gallery:    '▣',
  logos:      '▦',
  cta:        '➤',
  schedule:   '⏱',
  qa:         '?',
  capital:    '$',
  embed:      '⌘',
  login:      '🔑',
};

/**
 * v0.0.120 — Stage 3b labels/descriptions are now resolved through the
 * i18n bundle. Callers that already have a `BlockEditorStrings` slice
 * should call `getBlockTypeMeta(s)` (preferred). For non-localized
 * surfaces (e.g. legacy server-rendered tooling), `BLOCK_TYPE_META`
 * still exposes the English defaults.
 *
 * Option (a) from the prompt: keep BLOCK_TYPE_META as a Record so
 * existing call sites keep typechecking; they pick up the EN copy.
 * UI surfaces that need localisation switch to `getBlockTypeMeta(s)`.
 */
export function getBlockTypeMeta(s: BlockEditorStrings): Record<BlockType, BlockTypeMeta> {
  return {
    navigation: { type: 'navigation', label: s.block_navigation_label, icon: BLOCK_TYPE_ICONS.navigation, description: s.block_navigation_desc },
    hero:       { type: 'hero',       label: s.block_hero_label,       icon: BLOCK_TYPE_ICONS.hero,       description: s.block_hero_desc },
    text_image: { type: 'text_image', label: s.block_text_image_label, icon: BLOCK_TYPE_ICONS.text_image, description: s.block_text_image_desc },
    documents:  { type: 'documents',  label: s.block_documents_label,  icon: BLOCK_TYPE_ICONS.documents,  description: s.block_documents_desc },
    footer:     { type: 'footer',     label: s.block_footer_label,     icon: BLOCK_TYPE_ICONS.footer,     description: s.block_footer_desc },
    activity:   { type: 'activity',   label: s.block_activity_label,   icon: BLOCK_TYPE_ICONS.activity,   description: s.block_activity_desc },
    news:       { type: 'news',       label: s.block_news_label,       icon: BLOCK_TYPE_ICONS.news,       description: s.block_news_desc },
    contacts:   { type: 'contacts',   label: s.block_contacts_label,   icon: BLOCK_TYPE_ICONS.contacts,   description: s.block_contacts_desc },
    accordion:  { type: 'accordion',  label: s.block_accordion_label,  icon: BLOCK_TYPE_ICONS.accordion,  description: s.block_accordion_desc },
    table:      { type: 'table',      label: s.block_table_label,      icon: BLOCK_TYPE_ICONS.table,      description: s.block_table_desc },
    divider:    { type: 'divider',    label: s.block_divider_label,    icon: BLOCK_TYPE_ICONS.divider,    description: s.block_divider_desc },
    stats:      { type: 'stats',      label: s.block_stats_label,      icon: BLOCK_TYPE_ICONS.stats,      description: s.block_stats_desc },
    team:       { type: 'team',       label: s.block_team_label,       icon: BLOCK_TYPE_ICONS.team,       description: s.block_team_desc },
    gallery:    { type: 'gallery',    label: s.block_gallery_label,    icon: BLOCK_TYPE_ICONS.gallery,    description: s.block_gallery_desc },
    logos:      { type: 'logos',      label: s.block_logos_label,      icon: BLOCK_TYPE_ICONS.logos,      description: s.block_logos_desc },
    cta:        { type: 'cta',        label: s.block_cta_label,        icon: BLOCK_TYPE_ICONS.cta,        description: s.block_cta_desc },
    schedule:   { type: 'schedule',   label: s.block_schedule_label,   icon: BLOCK_TYPE_ICONS.schedule,   description: s.block_schedule_desc },
    qa:         { type: 'qa',         label: s.block_qa_label,         icon: BLOCK_TYPE_ICONS.qa,         description: s.block_qa_desc },
    capital:    { type: 'capital',    label: s.block_capital_label,    icon: BLOCK_TYPE_ICONS.capital,    description: s.block_capital_desc },
    embed:      { type: 'embed',      label: s.block_embed_label,      icon: BLOCK_TYPE_ICONS.embed,      description: s.block_embed_desc },
    login:      { type: 'login',      label: s.block_login_label,      icon: BLOCK_TYPE_ICONS.login,      description: s.block_login_desc },
  };
}

// English baseline — used when no `strings` bundle is reachable (defensive
// fallback only; production call sites should always thread the bundle).
const EN_FALLBACK_META: Record<BlockType, BlockTypeMeta> = {
  navigation: { type: 'navigation', label: 'Top Bar',           icon: BLOCK_TYPE_ICONS.navigation, description: 'Sticky top bar with anchor links, optional logo and phone number.' },
  hero:       { type: 'hero',       label: 'Banner',            icon: BLOCK_TYPE_ICONS.hero,       description: 'Full-width banner with title, optional subtitle, background image, and optional CTA.' },
  text_image: { type: 'text_image', label: 'Text with Image',   icon: BLOCK_TYPE_ICONS.text_image, description: 'Deprecated — use Text Section with layout = image-left / image-right.' },
  documents:  { type: 'documents',  label: 'Document List',     icon: BLOCK_TYPE_ICONS.documents,  description: 'Inline-viewable PDF list. View-only, no download.' },
  footer:     { type: 'footer',     label: 'Footer',            icon: BLOCK_TYPE_ICONS.footer,     description: 'Three-column footer: colophon, contacts, legal links.' },
  activity:   { type: 'activity',   label: 'Text Section',      icon: BLOCK_TYPE_ICONS.activity,   description: 'Heading + rich text; variant (normal / quote / disclaimer / callout), optional image, optional CTA.' },
  news:       { type: 'news',       label: 'Timestamped List',  icon: BLOCK_TYPE_ICONS.news,       description: 'Date-ordered items with optional external link. Use for news, announcements, filings, etc.' },
  contacts:   { type: 'contacts',   label: 'Contact Card',      icon: BLOCK_TYPE_ICONS.contacts,   description: 'Address, phone, email, hours, optional map embed.' },
  accordion:  { type: 'accordion',  label: 'Collapsible List',  icon: BLOCK_TYPE_ICONS.accordion,  description: 'Expandable question / answer pairs. Use for FAQ, ToS sections, product features, etc.' },
  table:      { type: 'table',      label: 'Data Table',        icon: BLOCK_TYPE_ICONS.table,      description: 'Structured data in columns and rows. CSV paste supported.' },
  divider:    { type: 'divider',    label: 'Spacer',            icon: BLOCK_TYPE_ICONS.divider,    description: 'Visual break or empty space between sections.' },
  stats:      { type: 'stats',      label: 'Metric Tiles',      icon: BLOCK_TYPE_ICONS.stats,      description: 'KPI tiles — value + label, optional delta. 2 / 3 / 4 column layouts.' },
  team:       { type: 'team',       label: 'People Grid',       icon: BLOCK_TYPE_ICONS.team,       description: 'Photo + name + title + bio list with optional LinkedIn / email chips.' },
  gallery:    { type: 'gallery',    label: 'Image Gallery',     icon: BLOCK_TYPE_ICONS.gallery,    description: 'Single image or 2 / 3 / 4-column grid. Click-to-enlarge lightbox, no JS.' },
  logos:      { type: 'logos',      label: 'Logo / Trust Bar',  icon: BLOCK_TYPE_ICONS.logos,      description: 'Row of partner / auditor logos. Grayscale by default, colour on hover.' },
  cta:        { type: 'cta',        label: 'Call-to-Action',    icon: BLOCK_TYPE_ICONS.cta,        description: 'Standalone centred button block with optional heading + subheading.' },
  schedule:   { type: 'schedule',   label: 'Event Schedule',    icon: BLOCK_TYPE_ICONS.schedule,   description: 'Events with countdown, calendar, or list display. Supports recurrence.' },
  qa:         { type: 'qa',         label: 'Q&A Inbox',         icon: BLOCK_TYPE_ICONS.qa,         description: 'Per-deal investor Q&A. Submitted questions land in the admin inbox; visible answers render inline.' },
  capital:    { type: 'capital',    label: 'Capital Tracker',   icon: BLOCK_TYPE_ICONS.capital,    description: 'Per-LP committed / called / distributed / NAV. Each row is delivered ONLY to the matching investor session.' },
  embed:      { type: 'embed',      label: 'Custom Embed',      icon: BLOCK_TYPE_ICONS.embed,      description: 'Paste HTML or an iframe URL. Runs in a sandbox — cannot touch the rest of the page.' },
  login:      { type: 'login',      label: 'Investor Login',    icon: BLOCK_TYPE_ICONS.login,      description: 'Standalone email + NDA login surface. Visible only when the investor portal is enabled.' },
};

/**
 * @deprecated v0.0.120 — prefer `getBlockTypeMeta(s)` for localized labels.
 * Kept as the EN-only fallback for any caller that can't reach the i18n
 * bundle. New code should thread `BlockEditorStrings` through props.
 */
export const BLOCK_TYPE_META: Record<BlockType, BlockTypeMeta> = EN_FALLBACK_META;

export function blockLabel(type: BlockType, s?: BlockEditorStrings): string {
  if (s) return getBlockTypeMeta(s)[type]?.label ?? type;
  return EN_FALLBACK_META[type]?.label ?? type;
}

/**
 * Resolve a LocalizedText to a plain string for use in summaries, issue
 * messages, etc. Used by UI helpers that don't run inside LocaleContext and
 * so can't call `useLocale()`. Falls back to the default language and
 * then to the first non-empty entry — matches `pickLocale` semantics.
 */
function pickForSummary(field: LocalizedText | undefined, defaultLocale: string): string {
  return getLocaleText(field, defaultLocale, defaultLocale);
}

/**
 * UX-7: short preview of the block's current content for the collapsed-card
 * header. Keeps the user from having to expand every block to figure out
 * which "hero" is the one with the right title. Empty-state ("untitled",
 * "no documents", …) is deliberate — still tells the user something useful.
 *
 * Stage 3d — `defaultLocale` drives text selection. Single-language sites
 * default to 'en' and pass through plain strings; multi-language sites show
 * the default-language copy in the collapsed card so the header stays
 * readable when the user is translating another language.
 *
 * v0.0.130 — counts and unit nouns are localised via the i18n bundle plus a
 * tiny CLDR-style plural picker. EN call sites that don't pass a bundle
 * still get an English fallback so the public type signature stays back-
 * compatible.
 */
export function blockSummary(
  block: AnyBlock,
  defaultLocale: string = 'en',
  s?: BlockEditorStrings,
  uiLocale: PluralLocale = 'en',
): string {
  const trim = (str: string | undefined, n = 60): string => {
    if (!str) return '';
    const t = str.trim();
    return t.length > n ? t.slice(0, n - 1) + '…' : t;
  };
  const get = (field: LocalizedText | undefined, n = 60): string => trim(pickForSummary(field, defaultLocale), n);
  // Plural-form helpers — fall back to English if no bundle passed.
  const plural = (
    n: number,
    forms: { one: string; few: string; many: string } | { one: string; other: string },
  ): string => {
    if ('few' in forms) {
      return pickPlural(n, forms, uiLocale).replace('{n}', String(n));
    }
    return (n === 1 ? forms.one : forms.other).replace('{n}', String(n));
  };
  switch (block.type) {
    case 'navigation':
      return (
        get(block.title) ||
        (s
          ? plural(block.menu.length, {
              one: s.summary_menu_items_one,
              few: s.summary_menu_items_few,
              many: s.summary_menu_items_many,
            })
          : `${block.menu.length} menu item${block.menu.length === 1 ? '' : 's'}`)
      );
    case 'hero':
      return get(block.title) || (s ? s.summary_untitled_hero : 'untitled hero');
    case 'text_image':
      return (
        get(block.heading) ||
        (block.image_ref ? (s ? s.summary_image_only : 'image only') : (s ? s.summary_empty : 'empty'))
      );
    case 'documents': {
      const head = s
        ? plural(block.rows.length, {
            one: s.summary_pdfs_one,
            few: s.summary_pdfs_few,
            many: s.summary_pdfs_many,
          })
        : `${block.rows.length} PDF${block.rows.length === 1 ? '' : 's'}`;
      return head + (pickForSummary(block.title, defaultLocale) ? ` · ${get(block.title, 30)}` : '');
    }
    case 'footer':
      return (
        [pickForSummary(block.col1.heading, defaultLocale), pickForSummary(block.col2.heading, defaultLocale), pickForSummary(block.col3.heading, defaultLocale)]
          .filter(Boolean)
          .map((h) => trim(h, 20))
          .join(' · ') || (s ? s.summary_footer : 'footer')
      );
    case 'activity': {
      const variant = block.variant && block.variant !== 'normal' ? ` · ${block.variant}` : '';
      const layoutHint = block.layout && block.layout !== 'prose' ? ` · ${block.layout}` : '';
      return (get(block.heading) || (s ? s.summary_text_section : 'text section')) + variant + layoutHint;
    }
    case 'news': {
      const head = s
        ? plural(block.rows.length, {
            one: s.summary_items_one,
            few: s.summary_items_few,
            many: s.summary_items_many,
          })
        : `${block.rows.length} item${block.rows.length === 1 ? '' : 's'}`;
      return head + (pickForSummary(block.title, defaultLocale) ? ` · ${get(block.title, 30)}` : '');
    }
    case 'contacts':
      return (
        [block.email, block.phone, pickForSummary(block.address, defaultLocale)]
          .filter(Boolean)
          .slice(0, 2)
          .map((str) => trim(str, 30))
          .join(' · ') || (s ? s.summary_no_contact : 'no contact info')
      );
    case 'accordion': {
      const head = s
        ? plural(block.items.length, {
            one: s.summary_qa_pairs_one,
            few: s.summary_qa_pairs_few,
            many: s.summary_qa_pairs_many,
          })
        : `${block.items.length} Q&A`;
      return head + (pickForSummary(block.title, defaultLocale) ? ` · ${get(block.title, 30)}` : '');
    }
    case 'table':
      return `${block.columns.length}×${block.rows.length}` + (pickForSummary(block.title, defaultLocale) ? ` · ${get(block.title, 30)}` : '');
    case 'divider': {
      const heightTpl = s ? s.summary_height_label : 'height {h}';
      const hairline = s ? s.summary_hairline : 'hairline';
      return heightTpl.replace('{h}', String(block.height)) + (block.hairline ? ` · ${hairline}` : '');
    }
    case 'stats': {
      const head = s
        ? plural(block.items.length, {
            one: s.summary_tiles_one,
            few: s.summary_tiles_few,
            many: s.summary_tiles_many,
          })
        : `${block.items.length} tile${block.items.length === 1 ? '' : 's'}`;
      return head + (pickForSummary(block.heading, defaultLocale) ? ` · ${get(block.heading, 30)}` : '');
    }
    case 'team': {
      const head = s
        ? plural(block.items.length, {
            one: s.summary_people_one,
            few: s.summary_people_few,
            many: s.summary_people_many,
          })
        : `${block.items.length} ${block.items.length === 1 ? 'person' : 'people'}`;
      return head + (pickForSummary(block.heading, defaultLocale) ? ` · ${get(block.heading, 30)}` : '');
    }
    case 'gallery': {
      const head = s
        ? plural(block.items.length, {
            one: s.summary_images_one,
            few: s.summary_images_few,
            many: s.summary_images_many,
          })
        : `${block.items.length} image${block.items.length === 1 ? '' : 's'}`;
      return `${head} · ${block.layout ?? 'grid-3'}`;
    }
    case 'logos': {
      const head = s
        ? plural(block.items.length, {
            one: s.summary_logos_one,
            few: s.summary_logos_few,
            many: s.summary_logos_many,
          })
        : `${block.items.length} logo${block.items.length === 1 ? '' : 's'}`;
      return head + (pickForSummary(block.heading, defaultLocale) ? ` · ${get(block.heading, 30)}` : '');
    }
    case 'cta':
      return get(block.label) || (s ? s.summary_unconfigured_cta : 'unconfigured cta');
    case 'schedule': {
      const display = block.display ?? 'list';
      const head = s
        ? plural(block.items.length, {
            one: s.summary_events_one,
            few: s.summary_events_few,
            many: s.summary_events_many,
          })
        : `${block.items.length} event${block.items.length === 1 ? '' : 's'}`;
      return `${head} · ${display}`;
    }
    case 'embed':
      return `${block.mode} · ${trim(block.content, 40) || (s ? s.summary_empty : 'empty')}`;
    case 'login':
      return s ? s.summary_login_default : 'Investor sign-in';
    case 'qa':
      return get(block.heading) + ` · ${block.visibility ?? 'public'}` + (block.anonymous_to_other_investors ? ` · ${s ? s.summary_anonymous : 'anon'}` : '');
    case 'capital': {
      const head = s
        ? plural(block.rows.length, {
            one: s.summary_lps_one,
            few: s.summary_lps_few,
            many: s.summary_lps_many,
          })
        : `${block.rows.length} LP${block.rows.length === 1 ? '' : 's'}`;
      const sparkline = s ? s.summary_sparkline : 'sparkline';
      return `${head} · ${block.currency ?? 'USD'}` + (block.show_nav_history ? ` · ${sparkline}` : '');
    }
  }
}

/**
 * Construct a blank block of the given type. Caller is responsible for setting
 * id / order / anchor_id to sensible values.
 */
export function makeBlock(
  type: BlockType,
  order: number,
  id: string = crypto.randomUUID()
): AnyBlock {
  const base = {
    id,
    order,
    anchor_id: `${type}-${order}`,
    visible: true,
    style: { padding: 'md' as Padding },
  };
  switch (type) {
    case 'navigation':
      return { ...base, type, title: '', menu: [] };
    case 'hero':
      return { ...base, type, title: '' };
    case 'text_image':
      return { ...base, type, heading: '', rich_text: '', layout: 'image-right' };
    case 'documents':
      return { ...base, type, title: 'Documents', rows: [] };
    case 'footer':
      return {
        ...base,
        type,
        col1: { heading: '', rich_text: '' },
        col2: { heading: '', rich_text: '' },
        col3: { heading: '', rich_text: '' },
      };
    case 'activity':
      return {
        ...base,
        type,
        heading: '',
        rich_text: '',
        bullets: [],
        variant: 'normal',
        layout: 'prose',
      };
    case 'news':
      return { ...base, type, title: 'News', rows: [] };
    case 'contacts':
      return { ...base, type };
    case 'accordion':
      return { ...base, type, title: 'FAQ', items: [] };
    case 'table':
      return { ...base, type, title: 'Table', columns: [], rows: [] };
    case 'divider':
      return { ...base, type, height: 'md', hairline: true };
    case 'stats':
      return { ...base, type, items: [], columns: 3 };
    case 'team':
      return { ...base, type, items: [], columns: 3 };
    case 'gallery':
      return { ...base, type, items: [], layout: 'grid-3' };
    case 'logos':
      return { ...base, type, items: [] };
    case 'cta':
      return {
        ...base,
        type,
        label: '',
        url: '',
        button_style: 'primary',
        button_size: 'md',
        target: '_self',
      };
    case 'schedule':
      return { ...base, type, items: [], display: 'list' };
    case 'qa':
      // iter-3 B8: default mode is 'request_form' — questions go to the GP's
      // Inbox panel and are NOT shown publicly. The block author can flip to
      // 'public_thread' to restore the legacy v0.0.79 forum behaviour.
      return { ...base, type, heading: 'Investor Q&A', intro: '', visibility: 'public', mode: 'request_form', anonymous_to_other_investors: false };
    case 'capital':
      return { ...base, type, heading: 'Capital position', currency: 'USD', rows: [], show_nav_history: false, visibility: 'gated' };
    case 'embed':
      return { ...base, type, mode: 'url', content: '', height: 500, width: '100%' };
    case 'login':
      return { ...base, type };
  }
}

export function BlockEditor({
  block,
  onChange,
  hostId,
  slug,
  strings,
}: {
  block: AnyBlock;
  onChange: (next: AnyBlock) => void;
  hostId: string;
  slug: string;
  /** v0.0.120 — i18n bundle for the editor surface. Threaded down from the
   *  server component via SiteEditor so we can avoid cookie reads in the
   *  client and keep one resolved bundle per render. */
  strings: BlockEditorStrings;
}) {
  switch (block.type) {
    case 'navigation':
      return <NavigationEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'hero':
      return (
        <HeroEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
          strings={strings}
        />
      );
    case 'text_image':
      return (
        <TextImageEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
          strings={strings}
        />
      );
    case 'documents':
      return (
        <DocumentsEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
          strings={strings}
        />
      );
    case 'footer':
      return <FooterEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'activity':
      return (
        <ActivityEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
          strings={strings}
        />
      );
    case 'news':
      return <NewsEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'contacts':
      return <ContactsEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'accordion':
      return <AccordionEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'table':
      return <TableEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'divider':
      return <DividerEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'stats':
      return <StatsEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'team':
      return (
        <TeamEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
          strings={strings}
        />
      );
    case 'gallery':
      return (
        <GalleryEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
          strings={strings}
        />
      );
    case 'logos':
      return (
        <LogosEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
          strings={strings}
        />
      );
    case 'cta':
      return <CtaEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'schedule':
      return <ScheduleEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'qa':
      return <QAEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'capital':
      return <CapitalEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'embed':
      return <EmbedEditor block={block} onChange={onChange as never} strings={strings} />;
    case 'login':
      return <LoginEditor block={block} onChange={onChange as never} strings={strings} />;
    default:
      return (
        <div className="dim small">
          Unknown block type: {(block as { type: string }).type}
        </div>
      );
  }
}
