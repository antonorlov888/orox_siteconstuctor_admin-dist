"use strict";
// Theme -> CSS translation for the renderer.
// Emits a small block of custom properties + some theme-derived rules that
// the per-block CSS in styles.ts picks up via var(--foo).
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveTheme = resolveTheme;
exports.themeToCss = themeToCss;
exports.themeFontLinks = themeFontLinks;
const theme_presets_1 = require("../../../shared/theme-presets");
/** Resolve a theme, back-filling missing fields so v1 configs still render. */
function resolveTheme(theme) {
    if (!theme)
        return theme_presets_1.DEFAULT_THEME;
    // Defensive back-fill: if the theme object is partial (e.g. hand-edited),
    // merge it on top of DEFAULT_THEME so every var is defined.
    return {
        preset: theme.preset ?? theme_presets_1.DEFAULT_THEME.preset,
        colors: { ...theme_presets_1.DEFAULT_THEME.colors, ...(theme.colors ?? {}) },
        fonts: { ...theme_presets_1.DEFAULT_THEME.fonts, ...(theme.fonts ?? {}) },
        heading_style: theme.heading_style ?? theme_presets_1.DEFAULT_THEME.heading_style,
        radius: theme.radius ?? theme_presets_1.DEFAULT_THEME.radius,
        container: theme.container ?? theme_presets_1.DEFAULT_THEME.container,
    };
}
function radiusValue(r) {
    switch (r) {
        case 'none': return '0';
        case 'subtle': return '4px';
        case 'rounded': return '10px';
    }
}
function containerValue(c) {
    switch (c) {
        case 'narrow': return '880px';
        case 'default': return '1120px';
        case 'wide': return '1320px';
    }
}
/**
 * Parse a #rrggbb hex string. Returns null on malformed input. Used to
 * pick a sensible footer background (dark for light themes, lighter surface
 * for dark themes).
 */
function parseHex(hex) {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
    if (!m)
        return null;
    let h = m[1];
    if (h.length === 3)
        h = h.split('').map((c) => c + c).join('');
    const v = parseInt(h, 16);
    return { r: (v >> 16) & 0xff, g: (v >> 8) & 0xff, b: v & 0xff };
}
function luminance(hex) {
    const c = parseHex(hex);
    if (!c)
        return 1;
    // Rough perceived luminance (0..1).
    return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
}
/** true if the theme's overall background is dark (so text reads light on it). */
function isDarkTheme(t) {
    return luminance(t.colors.background) < 0.5;
}
/**
 * Pick a readable foreground colour for the given background.
 * Used for Hero text on the computed banner colour.
 */
function contrastOn(bg) {
    return luminance(bg) < 0.55 ? '#ffffff' : '#111111';
}
/**
 * Translate a Theme into a CSS custom-property block plus a couple of
 * heading-style-driven rules.
 *
 * Stage 3b BUG B: previously only colors.background, colors.accent, and
 * a couple of heading rules were wired through. Every block's default
 * background therefore inherited plain white — user-reported symptom
 * "Dark Professional only changes the font." This pass emits dedicated
 * background vars for each block family (hero, navigation, surface,
 * footer) and wires container/radius into actual layout rules.
 */
function themeToCss(theme) {
    const t = resolveTheme(theme);
    const radius = radiusValue(t.radius);
    const container = containerValue(t.container);
    const dark = isDarkTheme(t);
    // For light themes, footer is dark secondary; for dark themes, footer
    // uses surface so it doesn't clash with the page background.
    const footerBg = dark ? t.colors.surface : t.colors.secondary;
    const footerFg = dark ? t.colors.text : '#f7f9fc';
    // Hero banner background: primary for light themes (classic SPV look);
    // surface for dark themes so the banner sits a shade above page bg.
    // The hero still uses the user's bg_image_ref when provided; this is
    // the fallback colour behind it + the colour when no image is set.
    const heroBg = dark ? t.colors.surface : t.colors.primary;
    const heroFg = contrastOn(heroBg);
    const heroSubFg = dark
        ? 'rgba(255,255,255,0.72)'
        : 'rgba(255,255,255,0.86)';
    // Navigation bar: subtle contrast against page background. On dark themes
    // we use the lighter surface; on light themes we use the lightest surface
    // so the nav floats just above the page body.
    const navBg = dark ? t.colors.surface : '#ffffff';
    const navBorder = dark ? 'rgba(255,255,255,0.08)' : 'rgba(17,24,39,0.10)';
    // Section defaults: alternating sections get surface vs background.
    // Blocks still respect per-block `bg_color` overrides (the inline style
    // wins over var-driven defaults — see styles.ts .ff-block rules).
    const sectionBg = t.colors.background;
    const sectionAltBg = t.colors.surface;
    // Heading colour: on dark themes use the text colour so headings stay
    // readable; on light themes use the primary accent for that corporate
    // feel. Keep the foreground text colour separate from the heading colour.
    const headingColor = dark ? t.colors.text : t.colors.primary;
    // Muted text for dates, byline labels, etc.
    const mutedFg = dark ? 'rgba(230,232,238,0.62)' : 'rgba(17,24,39,0.56)';
    const borderSoft = dark ? 'rgba(255,255,255,0.10)' : 'rgba(17,24,39,0.12)';
    const borderStrong = dark ? 'rgba(255,255,255,0.18)' : 'rgba(17,24,39,0.20)';
    return `
:root {
  --color-primary:    ${t.colors.primary};
  --color-secondary:  ${t.colors.secondary};
  --color-accent:     ${t.colors.accent};
  --color-background: ${t.colors.background};
  --color-surface:    ${t.colors.surface};
  --color-text:       ${t.colors.text};
  --color-heading:    ${headingColor};
  --color-muted:      ${mutedFg};

  --color-nav-bg:     ${navBg};
  --color-nav-border: ${navBorder};

  --color-hero-bg:    ${heroBg};
  --color-hero-fg:    ${heroFg};
  --color-hero-sub:   ${heroSubFg};

  --color-section-bg:     ${sectionBg};
  --color-section-alt-bg: ${sectionAltBg};

  --color-footer-bg:  ${footerBg};
  --color-footer-fg:  ${footerFg};

  --ff-border:         ${borderSoft};
  --ff-border-strong:  ${borderStrong};

  --font-heading: ${t.fonts.heading_family};
  --font-body:    ${t.fonts.body_family};

  --radius:    ${radius};
  --radius-sm: calc(${radius} * 0.6);
  --container: ${container};

  --ff-max-width: var(--container);
  --ff-text:      var(--color-text);
  --ff-bg:        var(--color-background);
  --ff-accent:    var(--color-accent);
  --ff-surface:   var(--color-surface);
  --ff-muted:     var(--color-muted);
}
body { background: var(--color-background); color: var(--color-text); font-family: var(--font-body); }
h1, h2, h3, h4, h5, h6 { font-family: var(--font-heading); color: var(--color-heading); letter-spacing: -0.01em; }
${headingStyleRules(t.heading_style)}
`;
}
function headingStyleRules(style) {
    switch (style) {
        case 'serif':
            return `h1, h2, h3, h4, h5, h6 { font-weight: 700; }
.ff-hero-title { font-weight: 800; letter-spacing: -0.02em; }`;
        case 'sans':
            return `h1, h2, h3, h4, h5, h6 { font-weight: 700; letter-spacing: -0.02em; }
.ff-hero-title { font-weight: 800; letter-spacing: -0.03em; }`;
        case 'mixed':
            return `h1, .ff-hero-title { font-weight: 700; }
h2, h3 { font-weight: 600; }`;
    }
}
/**
 * HTML snippet for Google Fonts <link> tags. Uses preconnect per Google's
 * recommendation. Empty string if the theme has no google_import.
 */
function themeFontLinks(theme) {
    const t = resolveTheme(theme);
    const url = t.fonts.google_import;
    if (!url)
        return '';
    return [
        '<link rel="preconnect" href="https://fonts.googleapis.com" />',
        '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />',
        `<link rel="stylesheet" href="${escapeHtmlAttr(url)}" />`,
    ].join('\n  ');
}
function escapeHtmlAttr(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
//# sourceMappingURL=theme.js.map