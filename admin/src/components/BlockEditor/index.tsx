'use client';

import type { AnyBlock, LocalizedText, Padding } from '@/types/blocks';
import { getLocaleText } from '@/lib/i18n';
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

// Stage 3b (§12.2): all block labels are now functional rather than
// use-case-specific ("Banner" instead of "Hero", "Document List" instead
// of "Documents", etc.). This is a PURE admin-UI rename — schema `type`
// IDs (navigation/hero/text_image/...) stay stable for back-compat with
// every existing deployed config. Never rename a key in this map.
//
// Stage 3c appends metadata for the seven new block types; `activity` is
// re-labelled "Text Section" (already was) but now carries the Text+Image
// territory too.
export const BLOCK_TYPE_META: Record<BlockType, BlockTypeMeta> = {
  navigation: { type: 'navigation', label: 'Top Bar',           icon: '☰',  description: 'Sticky top bar with anchor links, optional logo and phone number.' },
  hero:       { type: 'hero',       label: 'Banner',            icon: '★',  description: 'Full-width banner with title, optional subtitle, background image, and optional CTA.' },
  text_image: { type: 'text_image', label: 'Text with Image',   icon: '▤',  description: 'Deprecated — use Text Section with layout = image-left / image-right.' },
  documents:  { type: 'documents',  label: 'Document List',     icon: '📄', description: 'Inline-viewable PDF list. View-only, no download.' },
  footer:     { type: 'footer',     label: 'Footer',            icon: '▭',  description: 'Three-column footer: colophon, contacts, legal links.' },
  activity:   { type: 'activity',   label: 'Text Section',      icon: '●',  description: 'Heading + rich text; variant (normal / quote / disclaimer / callout), optional image, optional CTA.' },
  news:       { type: 'news',       label: 'Timestamped List',  icon: '📰', description: 'Date-ordered items with optional external link. Use for news, announcements, filings, etc.' },
  contacts:   { type: 'contacts',   label: 'Contact Card',      icon: '✉',  description: 'Address, phone, email, hours, optional map embed.' },
  accordion:  { type: 'accordion',  label: 'Collapsible List',  icon: '▾',  description: 'Expandable question / answer pairs. Use for FAQ, ToS sections, product features, etc.' },
  table:      { type: 'table',      label: 'Data Table',        icon: '⊞',  description: 'Structured data in columns and rows. CSV paste supported.' },
  divider:    { type: 'divider',    label: 'Spacer',            icon: '—',  description: 'Visual break or empty space between sections.' },
  stats:      { type: 'stats',      label: 'Metric Tiles',      icon: '◆',  description: 'KPI tiles — value + label, optional delta. 2 / 3 / 4 column layouts.' },
  team:       { type: 'team',       label: 'People Grid',       icon: '◉',  description: 'Photo + name + title + bio list with optional LinkedIn / email chips.' },
  gallery:    { type: 'gallery',    label: 'Image Gallery',     icon: '▣',  description: 'Single image or 2 / 3 / 4-column grid. Click-to-enlarge lightbox, no JS.' },
  logos:      { type: 'logos',      label: 'Logo / Trust Bar',  icon: '▦',  description: 'Row of partner / auditor logos. Grayscale by default, colour on hover.' },
  cta:        { type: 'cta',        label: 'Call-to-Action',    icon: '➤',  description: 'Standalone centred button block with optional heading + subheading.' },
  schedule:   { type: 'schedule',   label: 'Event Schedule',    icon: '⏱',  description: 'Events with countdown, calendar, or list display. Supports recurrence.' },
  qa:         { type: 'qa',         label: 'Q&A Inbox',         icon: '?',  description: 'Per-deal investor Q&A. Submitted questions land in the admin inbox; visible answers render inline.' },
  capital:    { type: 'capital',    label: 'Capital Tracker',   icon: '$',  description: 'Per-LP committed / called / distributed / NAV. Each row is delivered ONLY to the matching investor session.' },
  embed:      { type: 'embed',      label: 'Custom Embed',      icon: '⌘',  description: 'Paste HTML or an iframe URL. Runs in a sandbox — cannot touch the rest of the page.' },
};

export function blockLabel(type: BlockType): string {
  return BLOCK_TYPE_META[type]?.label ?? type;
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
 */
export function blockSummary(block: AnyBlock, defaultLocale: string = 'en'): string {
  const trim = (s: string | undefined, n = 60): string => {
    if (!s) return '';
    const t = s.trim();
    return t.length > n ? t.slice(0, n - 1) + '…' : t;
  };
  const get = (field: LocalizedText | undefined, n = 60): string => trim(pickForSummary(field, defaultLocale), n);
  switch (block.type) {
    case 'navigation':
      return get(block.title) || `${block.menu.length} menu item${block.menu.length === 1 ? '' : 's'}`;
    case 'hero':
      return get(block.title) || 'untitled hero';
    case 'text_image':
      return get(block.heading) || (block.image_ref ? 'image only' : 'empty');
    case 'documents':
      return `${block.rows.length} PDF${block.rows.length === 1 ? '' : 's'}` + (pickForSummary(block.title, defaultLocale) ? ` · ${get(block.title, 30)}` : '');
    case 'footer':
      return [pickForSummary(block.col1.heading, defaultLocale), pickForSummary(block.col2.heading, defaultLocale), pickForSummary(block.col3.heading, defaultLocale)].filter(Boolean).map((h) => trim(h, 20)).join(' · ') || 'footer';
    case 'activity': {
      const variant = block.variant && block.variant !== 'normal' ? ` · ${block.variant}` : '';
      const layoutHint = block.layout && block.layout !== 'prose' ? ` · ${block.layout}` : '';
      return (get(block.heading) || 'text section') + variant + layoutHint;
    }
    case 'news':
      return `${block.rows.length} item${block.rows.length === 1 ? '' : 's'}` + (pickForSummary(block.title, defaultLocale) ? ` · ${get(block.title, 30)}` : '');
    case 'contacts':
      return [block.email, block.phone, pickForSummary(block.address, defaultLocale)].filter(Boolean).slice(0, 2).map((s) => trim(s, 30)).join(' · ') || 'no contact info';
    case 'accordion':
      return `${block.items.length} Q&A` + (pickForSummary(block.title, defaultLocale) ? ` · ${get(block.title, 30)}` : '');
    case 'table':
      return `${block.columns.length}×${block.rows.length}` + (pickForSummary(block.title, defaultLocale) ? ` · ${get(block.title, 30)}` : '');
    case 'divider':
      return `height ${block.height}${block.hairline ? ' · hairline' : ''}`;
    case 'stats':
      return `${block.items.length} tile${block.items.length === 1 ? '' : 's'}` + (pickForSummary(block.heading, defaultLocale) ? ` · ${get(block.heading, 30)}` : '');
    case 'team':
      return `${block.items.length} ${block.items.length === 1 ? 'person' : 'people'}` + (pickForSummary(block.heading, defaultLocale) ? ` · ${get(block.heading, 30)}` : '');
    case 'gallery':
      return `${block.items.length} image${block.items.length === 1 ? '' : 's'} · ${block.layout ?? 'grid-3'}`;
    case 'logos':
      return `${block.items.length} logo${block.items.length === 1 ? '' : 's'}` + (pickForSummary(block.heading, defaultLocale) ? ` · ${get(block.heading, 30)}` : '');
    case 'cta':
      return get(block.label) || 'unconfigured cta';
    case 'schedule': {
      const display = block.display ?? 'list';
      return `${block.items.length} event${block.items.length === 1 ? '' : 's'} · ${display}`;
    }
    case 'embed':
      return `${block.mode} · ${trim(block.content, 40) || 'empty'}`;
    case 'qa':
      return get(block.heading) + ` · ${block.visibility ?? 'public'}` + (block.anonymous_to_other_investors ? ' · anon' : '');
    case 'capital':
      return `${block.rows.length} LP${block.rows.length === 1 ? '' : 's'} · ${block.currency ?? 'USD'}` + (block.show_nav_history ? ' · sparkline' : '');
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
  }
}

export function BlockEditor({
  block,
  onChange,
  hostId,
  slug,
}: {
  block: AnyBlock;
  onChange: (next: AnyBlock) => void;
  hostId: string;
  slug: string;
}) {
  switch (block.type) {
    case 'navigation':
      return <NavigationEditor block={block} onChange={onChange as never} />;
    case 'hero':
      return (
        <HeroEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
        />
      );
    case 'text_image':
      return (
        <TextImageEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
        />
      );
    case 'documents':
      return (
        <DocumentsEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
        />
      );
    case 'footer':
      return <FooterEditor block={block} onChange={onChange as never} />;
    case 'activity':
      return (
        <ActivityEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
        />
      );
    case 'news':
      return <NewsEditor block={block} onChange={onChange as never} />;
    case 'contacts':
      return <ContactsEditor block={block} onChange={onChange as never} />;
    case 'accordion':
      return <AccordionEditor block={block} onChange={onChange as never} />;
    case 'table':
      return <TableEditor block={block} onChange={onChange as never} />;
    case 'divider':
      return <DividerEditor block={block} onChange={onChange as never} />;
    case 'stats':
      return <StatsEditor block={block} onChange={onChange as never} />;
    case 'team':
      return (
        <TeamEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
        />
      );
    case 'gallery':
      return (
        <GalleryEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
        />
      );
    case 'logos':
      return (
        <LogosEditor
          block={block}
          onChange={onChange as never}
          hostId={hostId}
          slug={slug}
        />
      );
    case 'cta':
      return <CtaEditor block={block} onChange={onChange as never} />;
    case 'schedule':
      return <ScheduleEditor block={block} onChange={onChange as never} />;
    case 'qa':
      return <QAEditor block={block} onChange={onChange as never} />;
    case 'capital':
      return <CapitalEditor block={block} onChange={onChange as never} />;
    case 'embed':
      return <EmbedEditor block={block} onChange={onChange as never} />;
    default:
      return (
        <div className="dim small">
          Unknown block type: {(block as { type: string }).type}
        </div>
      );
  }
}
