// shared/blocks.ts — CANONICAL. admin/ and vms/host-api/ expose re-export
// shims (admin/src/types/blocks.ts, vms/host-api/src/types/blocks.ts). The
// renderer imports directly via relative path. .github/workflows/schema-drift.yml
// hashes this file + the shim content to catch accidental local forks.

// Schema versions:
//   v1 — original 11 blocks; no `theme`.
//   v2 — adds SiteConfig.theme (site-level design system). Renderer must still
//        accept v1 configs by back-filling DEFAULT_THEME ("Classic Corporate").
//        Stage 3c (§12.3) additively expands the block catalogue — Text Section
//        gains variant/layout/image_ref, and seven new block types ship
//        (stats/team/gallery/logos/cta/schedule/embed). Schema version does
//        NOT bump: unknown types are skipped in the renderer for now, and
//        back-fill rules keep pre-3c configs rendering identically.
//        Stage 3d (§12.4) adds per-block CONTENT i18n — every text field is
//        widened to `string | LocalizedString`, and SiteConfig gains
//        `languages?`/`default_language?`. Still additive: plain strings and
//        configs without `languages` render identically to pre-3d.
export const SCHEMA_VERSION = 2;
export const SUPPORTED_SCHEMA_VERSIONS = [1, 2] as const;

export type Padding = 'sm' | 'md' | 'lg';
export type ImageLayout = 'image-left' | 'image-right';

// ---- Stage 3d content i18n --------------------------------------------
//
// Every text field that ends up visible to site visitors becomes a
// `LocalizedText`: either a plain string (single-language site, or a field
// the author decided not to translate — brand names, codes, etc.) or a
// `LocalizedString` map keyed by BCP-47 code.
//
// The renderer resolves the right branch via `pickLocale(field, lang,
// fallback)` at render time. Schema is additive: a v1 or v2 config in which
// every text field is still a plain string keeps rendering exactly as before.
//
// Kept a plain `string` key type rather than a union so operators can add
// new languages (e.g. `de-ch`) without a schema bump. `LanguageCode` is
// purely a documentation alias.

/** BCP-47 code, lowercase: 'en', 'ru', 'de-ch', etc. */
export type LanguageCode = string;

/** Canonical per-language text store. Missing keys fall back per
 *  `site.default_language`, then the first non-empty value in the map. */
export interface LocalizedString {
  [lang: LanguageCode]: string;
}

/** A text field that may be plain or per-language. Renderer picks via
 *  `pickLocale`; single-language sites author plain strings. */
export type LocalizedText = string | LocalizedString;

export interface BlockBase {
  id: string;
  type: string;
  order: number;
  anchor_id: string;
  visible: boolean;
  style: { bg_color?: string; padding: Padding };
}

// ---- Shared sub-schemas ------------------------------------------------
//
// Stage 3c §12.3: an optional Call-to-Action slot shared by hero / activity /
// stats / team. Additive — any block without this field renders identically
// to its pre-3c shape.
export type CtaButtonStyle = 'primary' | 'secondary' | 'ghost';
export type CtaButtonSize = 'sm' | 'md' | 'lg';
export type CtaTarget = '_blank' | '_self';
export interface CtaSlot {
  /** Stage 3d: localisable. */
  label: LocalizedText;
  url: string;
  style?: 'primary' | 'secondary';
}

export interface NavigationBlock extends BlockBase {
  type: 'navigation';
  logo_ref?: string;
  /** Stage 3d: localisable. */
  title: LocalizedText;
  menu: {
    /** Stage 3d: localisable. */
    label: LocalizedText;
    /** In-page anchor (required unless `url` is supplied). Renders `#<anchor>`. */
    anchor: string;
    /** v0.0.7 — optional external / cross-site link. When set, the menu item
     *  renders `<a href={url}>` and `anchor` is ignored. Accepts absolute
     *  URLs (`https://…`, `http://…`), mailto: / tel:, and same-host slug
     *  paths (`/site/<other-slug>/`). The operator UI lets the user type any
     *  string here; the renderer does no validation beyond passing it through
     *  as-is, so be intentional about what you paste. */
    url?: string;
  }[];
  phone?: string;
}

export interface HeroBlock extends BlockBase {
  type: 'hero';
  /** Stage 3d: localisable. */
  title: LocalizedText;
  /** Stage 3d: localisable. */
  legal_subtitle?: LocalizedText;
  bg_image_ref?: string;
  bg_color?: string;
  /** Stage 3c — optional CTA rendered below the hero title. */
  cta_slot?: CtaSlot;
}

export interface TextImageBlock extends BlockBase {
  type: 'text_image';
  /** Stage 3d: localisable. */
  heading: LocalizedText;
  /** Stage 3d: localisable. */
  rich_text: LocalizedText;
  image_ref?: string;
  layout: ImageLayout;
}

export interface DocumentRow {
  id: string;
  /** Stage 3d: localisable. */
  title: LocalizedText;
  file_ref: string;
  date?: string;
  size?: number;
  mime: 'application/pdf';  // PDF ONLY — enforced at all layers
}

export interface DocumentsBlock extends BlockBase {
  type: 'documents';
  /** Stage 3d: localisable. */
  title: LocalizedText;
  rows: DocumentRow[];
}

export interface FooterBlock extends BlockBase {
  type: 'footer';
  col1: {
    /** Stage 3d: localisable. */
    heading: LocalizedText;
    /** Stage 3d: localisable. */
    rich_text: LocalizedText;
  };
  col2: {
    /** Stage 3d: localisable. */
    heading: LocalizedText;
    /** Stage 3d: localisable. */
    rich_text: LocalizedText;
  };
  col3: {
    /** Stage 3d: localisable. */
    heading: LocalizedText;
    /** Stage 3d: localisable. */
    rich_text: LocalizedText;
  };
}

// Stage 3c §12.3: Activity is now the **Text Section** — a single block that
// carries a variant (normal / quote / disclaimer / callout) and an optional
// layout (prose / image-left / image-right). Schema `type` ID stays
// `"activity"` for back-compat with every existing deployed config. Missing
// fields back-fill to `variant: 'normal'` + `layout: 'prose'`, matching the
// pre-3c render exactly.
export type ActivityVariant = 'normal' | 'quote' | 'disclaimer' | 'callout';
export type ActivityLayout = 'prose' | 'image-left' | 'image-right';

export interface ActivityBlock extends BlockBase {
  type: 'activity';
  /** Stage 3d: localisable. */
  heading: LocalizedText;
  /** Stage 3d: localisable. */
  rich_text: LocalizedText;
  /** Stage 3d: each bullet localisable. */
  bullets: LocalizedText[];
  /** Stage 3c — visual variant. Defaults to 'normal' when absent. */
  variant?: ActivityVariant;
  /** Stage 3c — layout. Defaults to 'prose' when absent. image-left / image-right use `image_ref`. */
  layout?: ActivityLayout;
  /** Stage 3c — optional image for image-left / image-right layouts. */
  image_ref?: string;
  /** Stage 3c — optional CTA rendered below the body. */
  cta_slot?: CtaSlot;
}

export interface NewsRow {
  date: string;
  /** Stage 3d: localisable. */
  summary: LocalizedText;
  external_link: string;
}
/** v0.4.1 §12.3 — optional News grouping. When `group_by` is absent or
 *  `'none'` the block renders as the classic flat list (existing behaviour
 *  unchanged). When set, the renderer sorts items by `date` descending and
 *  emits a muted header before each year/quarter/month bucket. */
export type NewsGroupBy = 'none' | 'year' | 'quarter' | 'month';
export interface NewsBlock extends BlockBase {
  type: 'news';
  /** Stage 3d: localisable. */
  title: LocalizedText;
  rows: NewsRow[];
  /** v0.4.1 — optional grouping. Defaults to 'none' (flat list). */
  group_by?: NewsGroupBy;
}

export interface ContactsBlock extends BlockBase {
  type: 'contacts';
  /** Stage 3d: localisable. */
  address?: LocalizedText;
  phone?: string;
  email?: string;
  /** Stage 3d: localisable. */
  hours?: LocalizedText;
  map_embed?: string;
}

export interface AccordionItem {
  /** Stage 3d: localisable. */
  question: LocalizedText;
  /** Stage 3d: localisable. */
  answer: LocalizedText;
}
/** v0.4.1 §12.3 — optional Accordion layout. `list` (default) is the
 *  classic single-column stack; `grid-2`/`grid-3` render items in a
 *  responsive grid. Mobile always collapses to a single column via the
 *  renderer CSS media query. */
export type AccordionLayout = 'list' | 'grid-2' | 'grid-3';
export interface AccordionBlock extends BlockBase {
  type: 'accordion';
  /** Stage 3d: localisable. */
  title: LocalizedText;
  items: AccordionItem[];
  /** v0.4.1 — optional layout. Defaults to 'list' (stacked column). */
  layout?: AccordionLayout;
}

export interface TableBlock extends BlockBase {
  type: 'table';
  /** Stage 3d: localisable. */
  title: LocalizedText;
  columns: {
    /** Stage 3d: localisable column header. */
    label: LocalizedText;
    key: string;
  }[];
  /** Stage 3d: each cell value localisable. `key` stays a plain string (it's
   *  a structural identifier, not display text). */
  rows: Record<string, LocalizedText>[];
}

export interface DividerBlock extends BlockBase {
  type: 'divider';
  height: 'sm' | 'md' | 'lg';
  hairline: boolean;
}

// ---- Stage 3c new blocks -----------------------------------------------

/** Metric tile (value is a free-form string so users aren't boxed into numeric
 *  formatting — "$1.2B", "+8.3%", "150+" all render the same way). Delta
 *  renders as a pill; direction controls colour (up = green, down = red).
 *
 *  Stage 3d: `value` stays a plain string because the user decides whether
 *  "$1.2B" translates (usually no). `label` is localisable. */
export interface StatsItem {
  value: string;
  /** Stage 3d: localisable. */
  label: LocalizedText;
  delta_pct?: number;
  delta_direction?: 'up' | 'down';
}
export interface StatsBlock extends BlockBase {
  type: 'stats';
  /** Stage 3d: localisable. */
  heading?: LocalizedText;
  items: StatsItem[];
  /** Number of tile columns at desktop width. Defaults to 3 when absent. */
  columns?: 2 | 3 | 4;
  /** Stage 3c — optional CTA. */
  cta_slot?: CtaSlot;
}

/** Person in the team / advisory grid. photo_ref is an uploaded image. */
export interface TeamMember {
  /** Stage 3d: localisable. */
  name: LocalizedText;
  /** Stage 3d: localisable. */
  title: LocalizedText;
  /** Stage 3d: localisable. */
  bio?: LocalizedText;
  photo_ref?: string;
  linkedin_url?: string;
  email?: string;
}
export interface TeamBlock extends BlockBase {
  type: 'team';
  /** Stage 3d: localisable. */
  heading?: LocalizedText;
  items: TeamMember[];
  columns?: 2 | 3 | 4;
  /** Stage 3c — optional CTA. */
  cta_slot?: CtaSlot;
}

/** Single image in the gallery. `ref` is an uploaded-asset file_ref; `alt` and
 *  `caption` are optional admin-entered text.  */
export interface GalleryItem {
  ref: string;
  /** Stage 3d: localisable. */
  alt?: LocalizedText;
  /** Stage 3d: localisable. */
  caption?: LocalizedText;
}
export type GalleryLayout = 'single' | 'grid-2' | 'grid-3' | 'grid-4';
export interface GalleryBlock extends BlockBase {
  type: 'gallery';
  /** Stage 3d: localisable. */
  heading?: LocalizedText;
  items: GalleryItem[];
  layout?: GalleryLayout;
}

/** Trust-bar logo. `ref` is an uploaded image; `caption` shows below each
 *  logo in a secondary tone; `link_url` wraps the logo in an anchor. */
export interface LogosItem {
  ref: string;
  /** Stage 3d: localisable. */
  alt: LocalizedText;
  link_url?: string;
  /** Stage 3d: localisable. */
  caption?: LocalizedText;
}
export interface LogosBlock extends BlockBase {
  type: 'logos';
  /** Stage 3d: localisable. */
  heading?: LocalizedText;
  items: LogosItem[];
}

/** Standalone CTA button block. Distinct from the optional cta_slot embedded
 *  in hero / activity / stats / team. Use at the end of a page or between
 *  sections when a CTA deserves its own row. Button visual variant lives
 *  under `button_style` / `button_size` — `style` is reserved for BlockBase
 *  inline padding/bg. */
export interface CtaBlock extends BlockBase {
  type: 'cta';
  /** Stage 3d: localisable. */
  heading?: LocalizedText;
  /** Stage 3d: localisable. */
  subheading?: LocalizedText;
  /** Stage 3d: localisable. */
  label: LocalizedText;
  url: string;
  button_style?: CtaButtonStyle;
  button_size?: CtaButtonSize;
  target?: CtaTarget;
}

/** Single event in the schedule. `datetime` is ISO 8601 UTC. Recurrence
 *  rolls past-date instances forward deterministically; the renderer computes
 *  the next upcoming instance for countdown / list display. */
export type ScheduleRecurrence =
  | 'none'
  | 'daily'
  | 'weekly'
  | 'monthly'                     // same day-of-month each month
  | 'monthly_first_day'           // 1st of every month
  | 'monthly_last_day'            // 28/29/30/31 depending on month
  | 'monthly_last_business_day'   // last Mon-Fri of each month
  | 'quarterly'
  | 'yearly';
export interface ScheduleItem {
  /** Stage 3d: localisable. */
  name: LocalizedText;
  /** ISO 8601 UTC, second precision. */
  datetime: string;
  recurrence?: ScheduleRecurrence;
  /** Applied AFTER the recurrence base date is computed. Negative shifts
   *  earlier (e.g. -3 with monthly_last_day = "3 days before end of
   *  month"). Positive shifts later. */
  offset_days?: number;
  /** Stage 3d: localisable. */
  description?: LocalizedText;
  link_url?: string;
}
export type ScheduleDisplay = 'countdown' | 'calendar' | 'list' | 'all';
export interface ScheduleBlock extends BlockBase {
  type: 'schedule';
  /** Stage 3d: localisable. */
  heading?: LocalizedText;
  items: ScheduleItem[];
  display?: ScheduleDisplay;
}

/** Custom embed rendered inside a sandboxed iframe. Two modes:
 *   - 'html' — `content` is raw HTML pasted by the user, rendered via srcDoc.
 *   - 'url'  — `content` is an external URL, rendered via src.
 *  Sandbox is mandatory (`sandbox="allow-scripts"`) — no opt-out. */
export type EmbedMode = 'html' | 'url';
export interface EmbedBlock extends BlockBase {
  type: 'embed';
  mode: EmbedMode;
  /** `content` stays a plain string. For mode='html' it's structural
   *  markup (often not user-visible text); for mode='url' it's a URL. Users
   *  who need per-language embeds create one Embed block per language and
   *  hide/show via visibility. */
  content: string;
  /** Iframe height in CSS pixels. Defaults to 500 when absent. */
  height?: number;
  /** Iframe width (CSS length, e.g. '100%', '640px'). Defaults to '100%'. */
  width?: string;
  /** Stage 3d: localisable. */
  heading?: LocalizedText;
}

export type AnyBlock =
  | NavigationBlock | HeroBlock | TextImageBlock | DocumentsBlock
  | FooterBlock | ActivityBlock | NewsBlock | ContactsBlock
  | AccordionBlock | TableBlock | DividerBlock
  | StatsBlock | TeamBlock | GalleryBlock | LogosBlock
  | CtaBlock | ScheduleBlock | EmbedBlock;

// ---- Site-level theme (schema v2) -------------------------------------
//
// A Theme is converted to CSS custom properties by the renderer. Per-block
// style overrides (bg_color, padding) still win — the theme only supplies
// defaults so even a plain regulatory site looks polished.

export type HeadingStyle = 'serif' | 'sans' | 'mixed';
export type ThemeRadius = 'none' | 'subtle' | 'rounded';
export type ThemeContainer = 'narrow' | 'default' | 'wide';

export interface ThemeColors {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  surface: string;
  text: string;
}

export interface ThemeFonts {
  heading_family: string;
  body_family: string;
  /** Optional Google Fonts URL. Empty/undefined means fall back to system stack. */
  google_import?: string;
}

export interface Theme {
  /** Reference to the preset the theme was derived from, if any. */
  preset?: string;
  colors: ThemeColors;
  fonts: ThemeFonts;
  heading_style: HeadingStyle;
  radius: ThemeRadius;
  container: ThemeContainer;
}

export interface SiteConfig {
  slug: string;
  schema_version: number;
  version: number;
  created_at: string;
  updated_at: string;
  blocks: AnyBlock[];
  /** Present in schema v2+. v1 configs are back-filled with DEFAULT_THEME at read time. */
  theme?: Theme;
  /** Stage 3d — list of BCP-47 language codes this site is authored in. When
   *  absent or ≤1 entry, the admin hides the language tab strip and the
   *  renderer treats everything as single-language (plain strings remain
   *  plain). When length > 1, the renderer emits one HTML file per language
   *  and the Navigation block gains a language switcher. */
  languages?: LanguageCode[];
  /** Stage 3d — default language. Used both as the top-level file (`/index.html`)
   *  and as the fallback when a field is missing a translation. Defaults to
   *  `languages[0]` or 'en' when absent. */
  default_language?: LanguageCode;
}
