"use strict";
// Baseline stylesheet inlined into every rendered page. The theme-driven
// :root block lives separately (see theme.ts) and is emitted _before_ this
// stylesheet so these rules pick up its custom properties.
//
// Stage 3b BUG B: every block that previously defaulted to `white` now
// reads from a theme variable. Hero in particular used `color:#fff` and
// no background; on a dark theme that produced white-on-white copy. All
// the `--color-hero-*` / `--color-nav-*` / `--color-section-*` vars are
// defined in theme.ts based on the theme's primary + surface colours.
Object.defineProperty(exports, "__esModule", { value: true });
exports.BASE_CSS = void 0;
exports.BASE_CSS = `
/* NOTE: do NOT declare a :root {} block here. themeToCss() already emits every
   --color-*, --font-*, --ff-* token before this stylesheet, so a second :root
   here would override the theme (same specificity, later wins). That was the
   bug behind 'sites visual is down': dark-theme presets rendered as white
   because the base :root re-set --color-background: #fff at the end. */
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: var(--font-body);
  color: var(--color-text);
  background: var(--color-background);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}
a { color: var(--color-accent); text-decoration: none; }
a:hover { text-decoration: underline; }
img { max-width: 100%; height: auto; display: block; }
p { margin: 0 0 1em; }

/* Default section background: every block picks up the page background
   unless it sets its own bg_color. Specific blocks below override (hero,
   nav, footer).  */
.ff-block { width: 100%; background: var(--color-section-bg); color: var(--color-text); }
.ff-pad-sm { padding: var(--ff-pad-sm) 0; }
.ff-pad-md { padding: var(--ff-pad-md) 0; }
.ff-pad-lg { padding: var(--ff-pad-lg) 0; }
.ff-block > *:not(.ff-rich-text) { max-width: var(--ff-max-width); margin: 0 auto; padding-left: 1.25rem; padding-right: 1.25rem; }

/* Navigation — sits on its own light bg, not the section alt bg */
.ff-navigation { background: var(--color-nav-bg); border-bottom: 1px solid var(--color-nav-border); }
.ff-navigation .ff-nav-inner { display: flex; align-items: center; gap: 1rem; }
.ff-nav-brand { display: flex; align-items: center; gap: .6rem; color: var(--color-primary); font-family: var(--font-heading); font-weight: 700; font-size: 1.05rem; letter-spacing: -0.01em; }
.ff-nav-brand:hover { text-decoration: none; }
.ff-nav-logo { height: 32px; width: auto; display: block; }
.ff-nav-menu { list-style: none; display: flex; gap: 1.75rem; margin: 0 0 0 auto; padding: 0; }
.ff-nav-menu a { color: var(--color-text); font-weight: 500; font-size: .92rem; }
.ff-nav-menu a:hover { color: var(--color-primary); text-decoration: none; }
.ff-nav-phone { margin-left: 1.5rem; color: var(--color-primary); font-weight: 600; font-size: .95rem; }

/* Stage 3d — multi-language chip list in the top bar. Only appears when
   the site has >1 language configured. Active chip picks up primary colour,
   inactive chips stay muted so the UI doesn't compete with the menu. */
.ff-nav-lang { list-style: none; display: flex; gap: .35rem; margin: 0 0 0 1rem; padding: 0; align-items: center; }
.ff-nav-lang-chip {
  display: inline-block;
  padding: .15rem .5rem;
  border-radius: calc(var(--radius) / 2);
  border: 1px solid var(--color-nav-border);
  color: var(--color-text);
  font-size: .72rem;
  font-weight: 600;
  letter-spacing: .04em;
  text-transform: uppercase;
  line-height: 1.4;
}
.ff-nav-lang-chip:hover { text-decoration: none; color: var(--color-primary); border-color: var(--color-primary); }
.ff-nav-lang-active { background: var(--color-primary); color: var(--color-hero-fg, #fff); border-color: var(--color-primary); }
.ff-nav-lang-active:hover { color: var(--color-hero-fg, #fff); }

/* Hero — theme-driven background when no bg_image_ref is supplied, so the
   banner is never "white on white". Gradient + image overlay win over the
   flat colour when an image is attached. */
.ff-hero {
  background: var(--color-hero-bg);
  background-size: cover;
  background-position: center;
  color: var(--color-hero-fg);
  position: relative;
}
.ff-hero::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.22) 100%); pointer-events: none; }
.ff-hero-inner { text-align: center; padding-top: 5rem; padding-bottom: 5rem; position: relative; z-index: 1; }
.ff-hero-title { font-size: clamp(2rem, 5vw, 3.75rem); margin: 0 0 .6rem; color: inherit; line-height: 1.1; }
.ff-hero-subtitle { font-size: .95rem; color: var(--color-hero-sub); margin: 0; max-width: 640px; margin-left: auto; margin-right: auto; line-height: 1.5; }

/* Text + image */
.ff-text-image { background: var(--color-section-bg); }
.ff-text-image h2 { font-size: 1.75rem; margin: 0 0 1rem; }
.ff-text-image-inner { display: grid; grid-template-columns: 1fr 1fr; gap: 3rem; align-items: center; }
.ff-layout-image-left .ff-text-image-inner .ff-text-image-image { order: 0; }
.ff-layout-image-left .ff-text-image-inner .ff-text-image-text  { order: 1; }
.ff-layout-image-right .ff-text-image-inner .ff-text-image-text  { order: 0; }
.ff-layout-image-right .ff-text-image-inner .ff-text-image-image { order: 1; }
.ff-text-image-image img { border-radius: var(--radius); box-shadow: var(--ff-shadow-md); }
@media (max-width: 720px) { .ff-text-image-inner { grid-template-columns: 1fr; gap: 1.5rem; } }

/* Documents — alt bg so the file cards read against a slightly different
   tone than the page body. */
.ff-documents { background: var(--color-section-alt-bg); }
.ff-documents h2 { font-size: 1.5rem; margin: 0 0 1.25rem; }
.ff-documents-list { list-style: none; padding: 0; margin: 0; display: grid; gap: .5rem; }
.ff-document-row { background: var(--color-background); border: 1px solid var(--ff-border); border-radius: var(--radius); transition: border-color .15s ease, transform .15s ease, box-shadow .15s ease; }
.ff-document-row:hover { border-color: var(--color-primary); box-shadow: var(--ff-shadow-sm); transform: translateY(-1px); }
.ff-document-row a { color: var(--color-text); display: flex; gap: 1rem; align-items: baseline; padding: 1rem 1.25rem; }
.ff-document-row a::before { content: "PDF"; font-size: .7rem; font-weight: 700; letter-spacing: .06em; color: var(--color-accent); background: var(--color-background); border: 1px solid var(--color-accent); padding: 2px 6px; border-radius: var(--radius-sm); align-self: center; }
.ff-document-title { font-weight: 500; flex: 1; }
.ff-document-date, .ff-document-size { color: var(--color-muted); font-size: .85rem; }

/* Footer — theme-driven. Picks a darker primary/secondary mix on light
   themes; on dark themes footer is the lightest surface. */
.ff-footer { background: var(--color-footer-bg); color: var(--color-footer-fg); margin-top: 2rem; }
.ff-footer h3 { color: var(--color-footer-fg); font-size: 1rem; margin-top: 0; margin-bottom: .75rem; letter-spacing: 0.02em; text-transform: uppercase; font-weight: 600; }
.ff-footer a { color: var(--color-accent); }
.ff-footer a:hover { filter: brightness(1.15); }
.ff-footer-inner { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2.5rem; }
.ff-footer-col p { font-size: .92rem; line-height: 1.6; }
@media (max-width: 720px) { .ff-footer-inner { grid-template-columns: 1fr; gap: 1.5rem; } }

/* Activity */
.ff-activity { background: var(--color-section-bg); }
.ff-activity h2 { font-size: 1.75rem; margin: 0 0 1rem; }
.ff-activity-bullets { padding-left: 1.25rem; margin: 1rem 0 0; }
.ff-activity-bullets li { margin-bottom: .4rem; }
.ff-activity-bullets li::marker { color: var(--color-accent); }

/* News */
.ff-news { background: var(--color-section-alt-bg); }
.ff-news h2 { font-size: 1.5rem; margin: 0 0 1.25rem; }
.ff-news-list { list-style: none; padding: 0; margin: 0; display: grid; gap: .5rem; }
.ff-news-row { background: var(--color-background); border: 1px solid var(--ff-border); border-radius: var(--radius); padding: 1rem 1.25rem; display: flex; gap: 1rem; align-items: baseline; transition: border-color .15s ease, box-shadow .15s ease; }
.ff-news-row:hover { border-color: var(--color-primary); box-shadow: var(--ff-shadow-sm); }
.ff-news-date { color: var(--color-muted); min-width: 7.5rem; font-variant-numeric: tabular-nums; font-size: .9rem; font-weight: 500; }
.ff-news-link { color: var(--color-text); font-weight: 500; flex: 1; }
.ff-news-link:hover { color: var(--color-primary); text-decoration: none; }

/* v0.4.1 §12.3 — optional News grouping. Muted header with a hairline
   divider so year/quarter/month buckets read clearly without competing with
   the items themselves. Buckets only render when group_by is set; flat
   lists continue to emit the original <ul class="ff-news-list"> markup. */
.ff-news-groups { display: flex; flex-direction: column; gap: 1.5rem; }
.ff-news-group-label {
  font-size: 0.78rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--color-muted);
  font-weight: 700;
  margin: 0 0 0.5rem;
  padding-bottom: 0.35rem;
  border-bottom: 1px solid var(--ff-border);
}

/* Contacts */
.ff-contacts { background: var(--color-section-bg); }
.ff-contacts h2 { font-size: 1.5rem; margin: 0 0 1.25rem; }
.ff-contacts-list { display: grid; grid-template-columns: max-content 1fr; gap: .5rem 1.5rem; }
.ff-contacts-list dt { color: var(--color-muted); font-size: .85rem; text-transform: uppercase; letter-spacing: .04em; font-weight: 600; }
.ff-contacts-list dd { margin: 0; color: var(--color-text); }
.ff-contacts-list a { color: var(--color-primary); }
.ff-contacts-map { margin-top: 1.5rem; border-radius: var(--radius); overflow: hidden; box-shadow: var(--ff-shadow-sm); }
.ff-contacts-map iframe { width: 100%; border: 0; height: 320px; display: block; }

/* Accordion */
.ff-accordion { background: var(--color-section-alt-bg); }
.ff-accordion h2 { font-size: 1.5rem; margin: 0 0 1.25rem; }
.ff-accordion-item { border: 1px solid var(--ff-border); margin-bottom: .5rem; border-radius: var(--radius); background: var(--color-background); }
.ff-accordion-item summary { padding: 1rem 1.25rem; cursor: pointer; font-weight: 600; color: var(--color-text); list-style: none; position: relative; padding-right: 2.5rem; }
.ff-accordion-item summary::-webkit-details-marker { display: none; }
.ff-accordion-item summary::after { content: "+"; position: absolute; right: 1.25rem; top: 50%; transform: translateY(-50%); color: var(--color-accent); font-size: 1.25rem; line-height: 1; font-weight: 400; }
.ff-accordion-item[open] summary::after { content: "−"; }
.ff-accordion-item[open] summary { border-bottom: 1px solid var(--ff-border); }
.ff-accordion-item .ff-rich-text { padding: 1rem 1.25rem; }

/* v0.4.1 §12.3 — optional Accordion grid layout. List (default) keeps
   each item at full width (stacked via the default block margin). Grid
   modes lay items out in 2 or 3 equal columns with a gap; the per-item
   margin-bottom is zeroed so the grid gap owns spacing. Mobile always
   collapses back to a single column. */
.ff-accordion-layout-grid-2 .ff-accordion-items,
.ff-accordion-layout-grid-3 .ff-accordion-items {
  display: grid;
  gap: 0.75rem;
  align-items: start;
}
.ff-accordion-layout-grid-2 .ff-accordion-items { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.ff-accordion-layout-grid-3 .ff-accordion-items { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.ff-accordion-layout-grid-2 .ff-accordion-item,
.ff-accordion-layout-grid-3 .ff-accordion-item { margin-bottom: 0; }
@media (max-width: 720px) {
  .ff-accordion-layout-grid-2 .ff-accordion-items,
  .ff-accordion-layout-grid-3 .ff-accordion-items { grid-template-columns: 1fr; }
}

/* Table */
.ff-table { background: var(--color-section-bg); }
.ff-table h2 { font-size: 1.5rem; margin: 0 0 1.25rem; }
.ff-table-el { width: 100%; border-collapse: collapse; border: 1px solid var(--ff-border); border-radius: var(--radius); overflow: hidden; }
.ff-table-el th, .ff-table-el td { padding: .75rem 1rem; border-bottom: 1px solid var(--ff-border); text-align: left; }
.ff-table-el tbody tr:last-child td { border-bottom: 0; }
.ff-table-el th { background: var(--color-surface); color: var(--color-primary); font-weight: 600; text-transform: uppercase; font-size: .78rem; letter-spacing: .05em; }
.ff-table-el tbody tr:hover { background: var(--color-surface); }

/* Divider */
.ff-divider { width: 100%; background: var(--color-section-bg); }
.ff-divider-sm { height: 1.5rem; }
.ff-divider-md { height: 3rem; }
.ff-divider-lg { height: 5rem; }
.ff-divider hr { border: 0; border-top: 1px solid var(--ff-border); margin: 0; }

/* =======================================================================
   Stage 3c — Text Section variants + layout, CTA slot, and seven new blocks
   ======================================================================= */

/* Shared CTA button tokens. Used by the optional cta_slot that lives
   inside hero/activity/stats/team AND by the standalone CtaBlock. */
.ff-cta-slot { margin-top: 1.5rem; display: flex; justify-content: center; }
.ff-cta-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.7rem 1.3rem;
  border-radius: var(--radius);
  font-weight: 600;
  font-size: 0.95rem;
  line-height: 1.2;
  text-decoration: none;
  transition: transform .12s ease, box-shadow .12s ease, background .12s ease, color .12s ease;
  cursor: pointer;
  border: 1px solid transparent;
}
.ff-cta-btn:hover { text-decoration: none; transform: translateY(-1px); box-shadow: var(--ff-shadow-md); }
.ff-cta-btn-primary   { background: var(--color-primary);   color: #fff; border-color: var(--color-primary); }
.ff-cta-btn-primary:hover { filter: brightness(1.08); }
.ff-cta-btn-secondary { background: var(--color-surface);   color: var(--color-primary); border-color: var(--color-primary); }
.ff-cta-btn-secondary:hover { background: var(--color-primary); color: #fff; }
.ff-cta-btn-ghost     { background: transparent;            color: var(--color-primary); border-color: transparent; }
.ff-cta-btn-ghost:hover { background: var(--color-surface); }
.ff-cta-btn-size-sm { padding: 0.45rem 0.9rem; font-size: 0.85rem; }
.ff-cta-btn-size-md { padding: 0.7rem 1.3rem; font-size: 0.95rem; }
.ff-cta-btn-size-lg { padding: 0.95rem 1.8rem; font-size: 1.05rem; }

/* Hero — centre the CTA under title+subtitle. */
.ff-hero .ff-cta-slot { margin-top: 1.75rem; }
.ff-hero .ff-cta-btn-primary { background: #fff; color: var(--color-primary); border-color: #fff; }
.ff-hero .ff-cta-btn-secondary { background: transparent; color: #fff; border-color: rgba(255,255,255,.75); }
.ff-hero .ff-cta-btn-secondary:hover { background: #fff; color: var(--color-primary); }

/* --- Text Section (activity) variants ------------------------------- */
/* Prose (default) already styled above. image-left/image-right use a
   flex row with image at ~40% width. On narrow viewports we stack. */
.ff-activity-inner.ff-activity-row { display: flex; gap: 2.5rem; align-items: center; }
.ff-activity-layout-image-left  .ff-activity-inner.ff-activity-row .ff-activity-image { order: 0; }
.ff-activity-layout-image-left  .ff-activity-inner.ff-activity-row .ff-activity-text  { order: 1; }
.ff-activity-layout-image-right .ff-activity-inner.ff-activity-row .ff-activity-text  { order: 0; }
.ff-activity-layout-image-right .ff-activity-inner.ff-activity-row .ff-activity-image { order: 1; }
.ff-activity-image { flex: 0 0 40%; }
.ff-activity-text  { flex: 1 1 auto; min-width: 0; }
.ff-activity-image img { border-radius: var(--radius); box-shadow: var(--ff-shadow-md); width: 100%; height: auto; }
@media (max-width: 720px) {
  .ff-activity-inner.ff-activity-row { flex-direction: column; gap: 1.5rem; }
  .ff-activity-image { flex: 1 1 auto; width: 100%; }
}

/* Variant: quote — centered italic with big marks. */
.ff-activity-variant-quote .ff-activity-inner { text-align: center; max-width: 780px; }
.ff-activity-variant-quote h2 { font-style: italic; font-weight: 500; font-size: clamp(1.35rem, 2.4vw, 1.9rem); position: relative; }
.ff-activity-variant-quote .ff-rich-text { font-style: italic; font-size: 1.1rem; color: var(--color-text); position: relative; padding: 0 1.5rem; }
.ff-activity-variant-quote .ff-rich-text::before {
  content: "\\201C";
  position: absolute;
  left: -0.5rem;
  top: -1rem;
  font-size: 3.5rem;
  font-family: Georgia, serif;
  color: var(--color-accent);
  line-height: 1;
}
.ff-activity-variant-quote .ff-rich-text::after {
  content: "\\201D";
  position: absolute;
  right: -0.5rem;
  bottom: -1.5rem;
  font-size: 3.5rem;
  font-family: Georgia, serif;
  color: var(--color-accent);
  line-height: 1;
}

/* Variant: disclaimer — bordered box, small grey text, "DISCLAIMER" label. */
.ff-activity-variant-disclaimer .ff-activity-inner {
  border: 1px solid var(--ff-border-strong);
  background: var(--color-surface);
  border-radius: var(--radius);
  padding: 1.25rem 1.5rem;
  color: var(--color-muted);
  font-size: 0.88rem;
  line-height: 1.5;
  max-width: var(--ff-max-width);
}
.ff-activity-variant-disclaimer .ff-activity-disclaimer-label {
  font-size: 0.68rem;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  font-weight: 700;
  color: var(--color-muted);
  margin-bottom: 0.5rem;
}
.ff-activity-variant-disclaimer h2 { font-size: 1rem; margin: 0 0 0.5rem; color: var(--color-text); }

/* Variant: callout — tinted box with accent border on the left. */
.ff-activity-variant-callout .ff-activity-inner {
  border-left: 4px solid var(--color-accent);
  background: var(--color-surface);
  padding: 1.5rem 1.75rem;
  border-radius: var(--radius);
}
.ff-activity-variant-callout h2 { color: var(--color-primary); margin-top: 0; }

/* --- Stats / Key Metrics --- */
.ff-stats { background: var(--color-section-bg); }
.ff-stats h2 { font-size: 1.5rem; margin: 0 0 1.5rem; }
.ff-stats-grid { display: grid; gap: 1rem; }
.ff-stats-cols-2 .ff-stats-grid { grid-template-columns: repeat(2, 1fr); }
.ff-stats-cols-3 .ff-stats-grid { grid-template-columns: repeat(3, 1fr); }
.ff-stats-cols-4 .ff-stats-grid { grid-template-columns: repeat(4, 1fr); }
@media (max-width: 720px) {
  .ff-stats-cols-2 .ff-stats-grid,
  .ff-stats-cols-3 .ff-stats-grid,
  .ff-stats-cols-4 .ff-stats-grid { grid-template-columns: 1fr; }
}
.ff-stats-tile {
  background: var(--color-surface);
  border: 1px solid var(--ff-border);
  border-radius: var(--radius);
  padding: 1.5rem 1.25rem;
  text-align: center;
  transition: border-color .15s ease, box-shadow .15s ease, transform .15s ease;
}
.ff-stats-tile:hover { border-color: var(--color-primary); box-shadow: var(--ff-shadow-sm); transform: translateY(-2px); }
.ff-stats-value { font-family: var(--font-heading); font-size: clamp(1.75rem, 3.5vw, 2.5rem); font-weight: 700; color: var(--color-primary); line-height: 1.1; margin-bottom: 0.35rem; }
.ff-stats-label { font-size: 0.82rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-muted); font-weight: 600; }
.ff-stats-delta { display: inline-block; margin-top: 0.75rem; padding: 0.15rem 0.55rem; border-radius: 999px; font-size: 0.78rem; font-weight: 600; }
.ff-stats-delta-up   { background: rgba(34, 139, 89, 0.12);  color: #1f7a4e; }
.ff-stats-delta-down { background: rgba(201, 42, 42, 0.12);  color: #a03131; }

/* --- Team / People Grid --- */
.ff-team { background: var(--color-section-alt-bg); }
.ff-team h2 { font-size: 1.5rem; margin: 0 0 1.5rem; }
.ff-team-grid { display: grid; gap: 1.5rem; }
.ff-team-cols-2 .ff-team-grid { grid-template-columns: repeat(2, 1fr); }
.ff-team-cols-3 .ff-team-grid { grid-template-columns: repeat(3, 1fr); }
.ff-team-cols-4 .ff-team-grid { grid-template-columns: repeat(4, 1fr); }
@media (max-width: 720px) {
  .ff-team-cols-2 .ff-team-grid,
  .ff-team-cols-3 .ff-team-grid,
  .ff-team-cols-4 .ff-team-grid { grid-template-columns: 1fr; }
}
.ff-team-card {
  background: var(--color-background);
  border: 1px solid var(--ff-border);
  border-radius: var(--radius);
  padding: 1.5rem 1.25rem;
  text-align: center;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.ff-team-card:hover { border-color: var(--color-primary); box-shadow: var(--ff-shadow-sm); }
.ff-team-photo { width: 120px; height: 120px; border-radius: 50%; overflow: hidden; margin: 0 auto 1rem; background: var(--color-surface); }
.ff-team-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ff-team-photo-placeholder {
  width: 100%; height: 100%;
  display: flex; align-items: center; justify-content: center;
  font-family: var(--font-heading);
  font-size: 2.5rem; font-weight: 700;
  color: var(--color-primary);
  background: var(--color-surface);
}
.ff-team-name { font-weight: 700; font-size: 1.05rem; margin-bottom: 0.2rem; color: var(--color-text); }
.ff-team-title { color: var(--color-muted); font-size: 0.88rem; margin-bottom: 0.75rem; }
.ff-team-bio { color: var(--color-text); font-size: 0.9rem; line-height: 1.5; margin: 0 0 0.75rem; }
.ff-team-links { display: flex; gap: 0.5rem; justify-content: center; }
.ff-team-chip {
  display: inline-flex;
  align-items: center; justify-content: center;
  width: 28px; height: 28px;
  border-radius: 50%;
  background: var(--color-surface);
  color: var(--color-primary);
  border: 1px solid var(--ff-border);
  font-weight: 700; font-size: 0.85rem;
  text-decoration: none;
  transition: background .15s ease, color .15s ease;
}
.ff-team-chip:hover { background: var(--color-primary); color: #fff; text-decoration: none; }

/* --- Gallery --- */
.ff-gallery { background: var(--color-section-bg); }
.ff-gallery h2 { font-size: 1.5rem; margin: 0 0 1.5rem; }
.ff-gallery-grid { display: grid; gap: 1rem; }
.ff-gallery-single  .ff-gallery-grid { grid-template-columns: 1fr; }
.ff-gallery-grid-2  .ff-gallery-grid { grid-template-columns: repeat(2, 1fr); }
.ff-gallery-grid-3  .ff-gallery-grid { grid-template-columns: repeat(3, 1fr); }
.ff-gallery-grid-4  .ff-gallery-grid { grid-template-columns: repeat(4, 1fr); }
@media (max-width: 720px) {
  .ff-gallery-grid-2 .ff-gallery-grid,
  .ff-gallery-grid-3 .ff-gallery-grid,
  .ff-gallery-grid-4 .ff-gallery-grid { grid-template-columns: 1fr; }
}
.ff-gallery-item { margin: 0; }
.ff-gallery-thumb-link { display: block; border-radius: var(--radius); overflow: hidden; box-shadow: var(--ff-shadow-sm); }
.ff-gallery-thumb-link img { width: 100%; height: 100%; object-fit: cover; display: block; aspect-ratio: 4/3; transition: transform .25s ease; }
.ff-gallery-thumb-link:hover img { transform: scale(1.04); }
.ff-gallery-single .ff-gallery-thumb-link img { aspect-ratio: auto; max-height: 560px; object-fit: contain; background: var(--color-surface); }
.ff-gallery-caption { font-size: 0.85rem; color: var(--color-muted); margin-top: 0.5rem; text-align: center; }

/* Lightbox — CSS :target trick. Hidden by default; becomes visible when
   the URL hash matches its id. Clicking the backdrop/close restores #top. */
.ff-gallery-lightbox {
  display: none;
  position: fixed; inset: 0;
  z-index: 1000;
  align-items: center; justify-content: center;
}
.ff-gallery-lightbox:target { display: flex; }
.ff-gallery-lightbox-backdrop {
  position: absolute; inset: 0;
  background: rgba(0, 0, 0, 0.82);
  cursor: zoom-out;
}
.ff-gallery-lightbox-body {
  position: relative;
  max-width: 92vw; max-height: 92vh;
  z-index: 1;
  background: transparent;
  display: flex; flex-direction: column; align-items: center; gap: 0.75rem;
}
.ff-gallery-lightbox-body img { max-width: 92vw; max-height: 80vh; object-fit: contain; border-radius: var(--radius); box-shadow: var(--ff-shadow-md); background: #111; }
.ff-gallery-lightbox-caption { color: #eee; font-size: 0.9rem; text-align: center; max-width: 640px; }
.ff-gallery-lightbox-close {
  position: absolute; top: -0.5rem; right: -0.5rem;
  width: 36px; height: 36px;
  display: inline-flex; align-items: center; justify-content: center;
  background: #fff; color: #111;
  border-radius: 50%;
  font-size: 1.4rem; line-height: 1; font-weight: 700;
  text-decoration: none;
  box-shadow: var(--ff-shadow-md);
}
.ff-gallery-lightbox-close:hover { text-decoration: none; }

/* --- Logos / Trust Bar --- */
.ff-logos { background: var(--color-section-bg); }
.ff-logos h2 { font-size: 1.15rem; margin: 0 0 1.25rem; color: var(--color-muted); text-transform: uppercase; letter-spacing: 0.06em; text-align: center; font-weight: 600; }
.ff-logos-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 2.5rem; }
.ff-logos-item { flex: 0 0 auto; text-align: center; }
.ff-logos-item img { max-height: 48px; width: auto; filter: grayscale(100%); opacity: 0.75; transition: filter .2s ease, opacity .2s ease; }
.ff-logos-item img:hover, .ff-logos-link:hover img { filter: grayscale(0); opacity: 1; }
.ff-logos-link { display: inline-block; text-decoration: none; }
.ff-logos-caption { display: block; font-size: 0.75rem; color: var(--color-muted); margin-top: 0.4rem; }

/* --- Standalone CTA block --- */
.ff-cta-block { background: var(--color-section-alt-bg); }
.ff-cta-block-inner { text-align: center; max-width: 720px; }
.ff-cta-block-heading { font-size: clamp(1.5rem, 3vw, 2.1rem); margin: 0 0 0.75rem; }
.ff-cta-block-sub { color: var(--color-muted); font-size: 1rem; margin: 0 0 1.5rem; }
.ff-cta-block-row { display: flex; justify-content: center; }

/* --- Schedule / Countdown --- */
.ff-schedule { background: var(--color-section-bg); }
.ff-schedule h2 { font-size: 1.5rem; margin: 0 0 1.25rem; }
.ff-schedule-empty { color: var(--color-muted); font-style: italic; text-align: center; padding: 1rem 0; }
.ff-schedule-countdown {
  border: 1px solid var(--ff-border);
  background: var(--color-surface);
  border-radius: var(--radius);
  padding: 1.75rem 1.5rem;
  text-align: center;
  margin-bottom: 1.5rem;
}
.ff-schedule-countdown-name { font-size: 1rem; color: var(--color-muted); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.5rem; font-weight: 600; }
.ff-schedule-countdown-clock { font-family: var(--font-heading); font-size: clamp(1.75rem, 4vw, 2.75rem); font-weight: 700; color: var(--color-primary); font-variant-numeric: tabular-nums; letter-spacing: 0.02em; }
.ff-schedule-countdown-done { color: var(--color-muted); font-style: italic; }
.ff-schedule-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
.ff-schedule-row { background: var(--color-background); border: 1px solid var(--ff-border); border-radius: var(--radius); padding: 0.9rem 1.2rem; display: flex; gap: 1.25rem; align-items: flex-start; }
.ff-schedule-row:hover { border-color: var(--color-primary); }
.ff-schedule-when { color: var(--color-muted); min-width: 11rem; font-variant-numeric: tabular-nums; font-size: 0.9rem; font-weight: 500; }
.ff-schedule-body { flex: 1; min-width: 0; }
.ff-schedule-name { font-weight: 600; color: var(--color-text); }
.ff-schedule-name a { color: var(--color-text); }
.ff-schedule-name a:hover { color: var(--color-primary); text-decoration: none; }
.ff-schedule-desc { font-size: 0.88rem; color: var(--color-muted); margin-top: 0.15rem; }
@media (max-width: 720px) {
  .ff-schedule-row { flex-direction: column; gap: 0.3rem; }
  .ff-schedule-when { min-width: 0; }
}

/* Calendar — compact month grid. */
.ff-schedule-calendar { background: var(--color-surface); border: 1px solid var(--ff-border); border-radius: var(--radius); padding: 1rem; }
.ff-schedule-calendar-head { font-weight: 700; font-size: 1.05rem; margin-bottom: 0.75rem; color: var(--color-primary); text-align: center; }
.ff-schedule-calendar-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
.ff-schedule-calendar-weekday { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-muted); text-align: center; padding: 0.4rem 0; font-weight: 600; }
.ff-schedule-calendar-cell { position: relative; background: var(--color-background); aspect-ratio: 1; display: flex; align-items: flex-start; justify-content: flex-end; padding: 0.3rem 0.4rem; border-radius: 2px; font-size: 0.85rem; color: var(--color-text); }
.ff-schedule-calendar-cell-empty { background: transparent; }
.ff-schedule-calendar-cell-event { background: var(--color-surface); font-weight: 700; color: var(--color-primary); }
.ff-schedule-calendar-dot { position: absolute; bottom: 0.25rem; left: 50%; transform: translateX(-50%); width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); }

/* --- Embed --- */
.ff-embed { background: var(--color-section-bg); }
.ff-embed h2 { font-size: 1.5rem; margin: 0 0 1.25rem; }
.ff-embed-frame { border: 1px solid var(--ff-border); border-radius: var(--radius); overflow: hidden; background: var(--color-surface); }
.ff-embed iframe { display: block; }
`;
//# sourceMappingURL=styles.js.map