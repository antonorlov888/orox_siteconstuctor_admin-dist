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
    // v0.0.74 — additional palettes inspired by best-color-palettes catalogues.
    // Curated to extend the "trust me with your capital" range without
    // duplicating any existing preset's colour story or font pairing.
    'Sunset Bronze',
    'Ocean Slate',
    'Forest Sage',
    'Pastel Calm',
    'High Contrast',
    'Brutalist Yellow',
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
    // Warm bronze + deep teal on cream. Distinctive without straying outside
    // the SPV register; reads "boutique merchant bank" rather than "fintech."
    'Sunset Bronze': {
        preset: 'Sunset Bronze',
        colors: {
            primary: '#1F3A3D',
            secondary: '#3F6E73',
            accent: '#C97B3F',
            background: '#FAF5EE',
            surface: '#F0E5D2',
            text: '#1F2A30',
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
    // Slate blue + soft cyan + linen — coastal / maritime feel. Pairs well
    // with infrastructure or shipping fund decks.
    'Ocean Slate': {
        preset: 'Ocean Slate',
        colors: {
            primary: '#1F3A5F',
            secondary: '#476282',
            accent: '#3FB0C0',
            background: '#F2F5F4',
            surface: '#E1E8EC',
            text: '#1B2733',
        },
        fonts: {
            heading_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            body_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            google_import: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap',
        },
        heading_style: 'sans',
        radius: 'subtle',
        container: 'default',
    },
    // Sage green + cream + walnut. ESG / sustainable / agriculture funds —
    // the "responsible capital" palette without leaning into clichéd greenwash.
    'Forest Sage': {
        preset: 'Forest Sage',
        colors: {
            primary: '#2E4032',
            secondary: '#5C6F4A',
            accent: '#A0784D',
            background: '#F4F1E8',
            surface: '#E5E1D2',
            text: '#1F2820',
        },
        fonts: {
            heading_family: '"Source Serif 4", Georgia, "Times New Roman", serif',
            body_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            google_import: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Source+Serif+4:wght@600;700&display=swap',
        },
        heading_style: 'mixed',
        radius: 'subtle',
        container: 'narrow',
    },
    // Soft mauve + lavender + cream. For wealth managers serving non-finance
    // audiences (family offices, art funds) — calm, light, low-saturation.
    'Pastel Calm': {
        preset: 'Pastel Calm',
        colors: {
            primary: '#5C4A6E',
            secondary: '#8C7BA1',
            accent: '#C9A6CC',
            background: '#FBF7FA',
            surface: '#F0EAF2',
            text: '#2E2533',
        },
        fonts: {
            heading_family: '"Playfair Display", Georgia, "Times New Roman", serif',
            body_family: '"Lato", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            google_import: 'https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Playfair+Display:wght@600;700;900&display=swap',
        },
        heading_style: 'serif',
        radius: 'rounded',
        container: 'narrow',
    },
    // Pure black/white with one amber accent. Hits WCAG AAA contrast on every
    // text-on-background pair — useful for accessibility-conscious deals.
    'High Contrast': {
        preset: 'High Contrast',
        colors: {
            primary: '#000000',
            secondary: '#1A1A1A',
            accent: '#FFB300',
            background: '#FFFFFF',
            surface: '#F2F2F2',
            text: '#000000',
        },
        fonts: {
            heading_family: '"IBM Plex Serif", Georgia, "Times New Roman", serif',
            body_family: '"IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            google_import: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Serif:wght@500;600;700&display=swap',
        },
        heading_style: 'mixed',
        radius: 'none',
        container: 'narrow',
    },
    // Black + yellow + neutral grey. Brutalist / editorial. Use when the deal
    // wants to stand out — not for traditional pension money.
    'Brutalist Yellow': {
        preset: 'Brutalist Yellow',
        colors: {
            primary: '#0A0A0A',
            secondary: '#262626',
            accent: '#F5C518',
            background: '#F5F5F2',
            surface: '#E8E8E2',
            text: '#0A0A0A',
        },
        fonts: {
            heading_family: '"Space Grotesk", "Inter", system-ui, sans-serif',
            body_family: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            google_import: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap',
        },
        heading_style: 'sans',
        radius: 'none',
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