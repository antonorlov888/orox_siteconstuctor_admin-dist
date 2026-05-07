"use strict";
// shared/theme-presets.ts — CANONICAL. admin/src/types/theme-presets.ts is a
// one-line re-export shim; the renderer imports directly. The
// schema-drift CI workflow hashes the shim content to catch accidental forks.
//
// Library of 5 named theme presets. Each one is a complete Theme object that
// can be dropped into SiteConfig.theme. The admin UI offers a one-click apply
// and the renderer reads Theme to emit CSS custom properties.
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_THEME = exports.FONT_PAIRS = exports.THEME_PRESETS = exports.PRESET_NAMES = void 0;
exports.getPreset = getPreset;
exports.PRESET_NAMES = [
    'Classic Corporate',
    'Modern Minimal',
    'Legal Document',
    'Financial Gold',
    'Dark Professional',
];
/**
 * Build a full Theme object tagged with the preset name. Useful so downstream
 * code can round-trip through JSON and still know which preset it started as.
 */
// Palettes tuned for SPV / fund / private-banking landing pages.
// Each set pulls from coolors.co "corporate" + established brand palettes
// (JPMorgan navy, Goldman burgundy, Apollo emerald, etc.) rather than
// the default tailwind colour ramp — the old presets looked too generic.
exports.THEME_PRESETS = {
    // Deep navy + warm gold. The classic "trust me with your capital" palette.
    // Navy: #0B2545 (JPMorgan-adjacent). Gold: #D4A259 (warm, not brassy).
    'Classic Corporate': {
        preset: 'Classic Corporate',
        colors: {
            primary: '#0B2545',
            secondary: '#13315C',
            accent: '#D4A259',
            background: '#FFFFFF',
            surface: '#F4F6FA',
            text: '#1B263B',
        },
        fonts: {
            heading_family: '"Source Serif 4", Georgia, "Times New Roman", serif',
            body_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            google_import: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Source+Serif+4:wght@600;700&display=swap',
        },
        heading_style: 'mixed',
        radius: 'subtle',
        container: 'default',
    },
    // Monochrome + electric blue accent. Feels contemporary and tech-forward.
    // Lifted from Stripe / Linear aesthetic — clean, single pop of colour.
    'Modern Minimal': {
        preset: 'Modern Minimal',
        colors: {
            primary: '#0D0D0D',
            secondary: '#3A3A3A',
            accent: '#0057FF',
            background: '#FFFFFF',
            surface: '#F5F5F7',
            text: '#0D0D0D',
        },
        fonts: {
            heading_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            body_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            google_import: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap',
        },
        heading_style: 'sans',
        radius: 'rounded',
        container: 'narrow',
    },
    // Warm cream paper + deep burgundy. Law-firm / prospectus aesthetic —
    // reads like a printed document. Burgundy is restrained, not loud.
    'Legal Document': {
        preset: 'Legal Document',
        colors: {
            primary: '#4A1E20',
            secondary: '#7B3539',
            accent: '#9A6A4A',
            background: '#FBF8F2',
            surface: '#F2EDE0',
            text: '#2A1A1B',
        },
        fonts: {
            heading_family: '"Merriweather", Georgia, "Times New Roman", serif',
            body_family: '"Merriweather", Georgia, "Times New Roman", serif',
            google_import: 'https://fonts.googleapis.com/css2?family=Merriweather:wght@400;700;900&display=swap',
        },
        heading_style: 'serif',
        radius: 'none',
        container: 'narrow',
    },
    // Deep forest emerald + refined gold, on warm cream. Apollo / Brookfield
    // vibe — old-money private equity. Emerald reads "asset management" more
    // distinctively than yet-another-navy.
    'Financial Gold': {
        preset: 'Financial Gold',
        colors: {
            primary: '#003B36',
            secondary: '#0F5F57',
            accent: '#C9A961',
            background: '#FBF9F3',
            surface: '#EFE9D8',
            text: '#1A2B28',
        },
        fonts: {
            heading_family: '"Playfair Display", Georgia, "Times New Roman", serif',
            body_family: '"Lato", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            google_import: 'https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Playfair+Display:wght@600;700;900&display=swap',
        },
        heading_style: 'serif',
        radius: 'subtle',
        container: 'default',
    },
    // Deep charcoal (not pure black) with teal accent. Hedge-fund / quant
    // aesthetic — think Bridgewater or Citadel tech pages. Teal pops without
    // screaming.
    'Dark Professional': {
        preset: 'Dark Professional',
        colors: {
            primary: '#E2E8F0',
            secondary: '#94A3B8',
            accent: '#14B8A6',
            background: '#0B1220',
            surface: '#1A2332',
            text: '#E2E8F0',
        },
        fonts: {
            heading_family: '"Space Grotesk", "Inter", system-ui, sans-serif',
            body_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            google_import: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap',
        },
        heading_style: 'sans',
        radius: 'rounded',
        container: 'wide',
    },
};
exports.FONT_PAIRS = [
    {
        id: 'inter-inter',
        label: 'Inter / Inter',
        heading_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        body_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        google_import: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap',
    },
    {
        id: 'sourceserif-inter',
        label: 'Source Serif 4 / Inter',
        heading_family: '"Source Serif 4", Georgia, "Times New Roman", serif',
        body_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        google_import: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Source+Serif+4:wght@600;700&display=swap',
    },
    {
        id: 'playfair-lato',
        label: 'Playfair Display / Lato',
        heading_family: '"Playfair Display", Georgia, "Times New Roman", serif',
        body_family: '"Lato", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        google_import: 'https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Playfair+Display:wght@600;700;900&display=swap',
    },
    {
        id: 'merriweather-merriweather',
        label: 'Merriweather / Merriweather',
        heading_family: '"Merriweather", Georgia, "Times New Roman", serif',
        body_family: '"Merriweather", Georgia, "Times New Roman", serif',
        google_import: 'https://fonts.googleapis.com/css2?family=Merriweather:wght@400;700;900&display=swap',
    },
    {
        id: 'spacegrotesk-inter',
        label: 'Space Grotesk / Inter',
        heading_family: '"Space Grotesk", "Inter", system-ui, sans-serif',
        body_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        google_import: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap',
    },
    {
        id: 'ibmplexserif-ibmplexsans',
        label: 'IBM Plex Serif / IBM Plex Sans',
        heading_family: '"IBM Plex Serif", Georgia, "Times New Roman", serif',
        body_family: '"IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        google_import: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Serif:wght@500;600;700&display=swap',
    },
    {
        id: 'system',
        label: 'System fonts (no Google import)',
        heading_family: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        body_family: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        google_import: '',
    },
];
/** Default theme returned when a config has no theme set (schema_version 1). */
exports.DEFAULT_THEME = exports.THEME_PRESETS['Classic Corporate'];
function getPreset(name) {
    if (name && exports.PRESET_NAMES.includes(name)) {
        return exports.THEME_PRESETS[name];
    }
    return exports.DEFAULT_THEME;
}
//# sourceMappingURL=theme-presets.js.map