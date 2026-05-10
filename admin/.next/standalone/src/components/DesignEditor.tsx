'use client';

import { useMemo } from 'react';
import type { Theme, ThemeColors } from '@/types/blocks';
import {
  THEME_PRESETS,
  PRESET_NAMES,
  FONT_PAIRS,
  DEFAULT_THEME,
  type PresetName,
} from '@/types/theme-presets';

/**
 * Design tab. Lets the user:
 *   - pick one of 5 named preset themes (one click applies)
 *   - tweak 6 colours (primary, secondary, accent, bg, surface, text)
 *   - pick a curated Google Fonts pair (heading + body)
 *   - choose heading style, border radius, container width
 *   - see a live preview of the current theme's buttons / cards / headings
 *
 * Deploy is owned by the parent SiteEditor — this component only mutates
 * config.theme.
 */
export default function DesignEditor({
  theme,
  onChange,
}: {
  theme: Theme | undefined;
  onChange: (next: Theme) => void;
}) {
  const current: Theme = theme ?? DEFAULT_THEME;

  function applyPreset(name: PresetName) {
    // Deep-clone so the preset library object doesn't get mutated in-place
    // when the user then tweaks a colour.
    const p = THEME_PRESETS[name];
    onChange({
      preset: p.preset,
      colors: { ...p.colors },
      fonts:  { ...p.fonts },
      heading_style: p.heading_style,
      radius:        p.radius,
      container:     p.container,
    });
  }

  function setColor<K extends keyof ThemeColors>(k: K, v: string) {
    const nextColors = { ...current.colors, [k]: v } as ThemeColors;
    onChange({ ...current, colors: nextColors, preset: undefined });
  }

  function setFontPair(id: string) {
    const fp = FONT_PAIRS.find((f) => f.id === id);
    if (!fp) return;
    onChange({
      ...current,
      fonts: {
        heading_family: fp.heading_family,
        body_family: fp.body_family,
        google_import: fp.google_import || undefined,
      },
      preset: undefined,
    });
  }

  function setField<K extends Exclude<keyof Theme, 'colors' | 'fonts' | 'preset'>>(
    k: K,
    v: Theme[K]
  ) {
    // Computed-key spread needs an explicit cast in strict mode.
    const next = { ...current, [k]: v, preset: undefined } as Theme;
    onChange(next);
  }

  // Match the current font pair by comparing families. Not perfect (user may
  // have tweaked individual families via JSON), but good enough for the dropdown.
  const currentPairId =
    FONT_PAIRS.find(
      (f) =>
        f.heading_family === current.fonts.heading_family &&
        f.body_family === current.fonts.body_family
    )?.id ?? 'custom';

  return (
    <div>
      <div className="card">
        <h2 style={{ margin: 0 }}>Preset</h2>
        <p className="dim small" style={{ marginTop: 4 }}>
          Pick a starting point. Colours and fonts below are editable after.
        </p>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
            gap: 12,
            marginTop: 12,
          }}
        >
          {PRESET_NAMES.map((name) => {
            const p = THEME_PRESETS[name];
            const active = current.preset === name;
            return (
              <button
                key={name}
                type="button"
                onClick={() => applyPreset(name)}
                style={{
                  textAlign: 'left',
                  padding: 12,
                  borderRadius: 8,
                  border: `2px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                  background: 'var(--bg-elev-2)',
                  color: 'var(--fg)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                <div style={{ fontWeight: 600, marginBottom: 6 }}>{name}</div>
                <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                  {(['primary', 'secondary', 'accent', 'background', 'surface', 'text'] as const).map(
                    (k) => (
                      <span
                        key={k}
                        title={`${k}: ${p.colors[k]}`}
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: 4,
                          background: p.colors[k],
                          border: '1px solid rgba(0,0,0,0.15)',
                        }}
                      />
                    )
                  )}
                </div>
                <div className="dim small">
                  {p.heading_style} · {p.radius} · {p.container}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="card">
        <h2 style={{ margin: 0 }}>Colours</h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 12,
            marginTop: 12,
          }}
        >
          {(['primary', 'secondary', 'accent', 'background', 'surface', 'text'] as const).map((k) => (
            <label key={k}>
              <span>{k}</span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="color"
                  value={current.colors[k]}
                  onChange={(e) => setColor(k, e.target.value)}
                  style={{
                    width: 40,
                    height: 32,
                    padding: 0,
                    border: '1px solid var(--border)',
                    borderRadius: 4,
                    background: 'transparent',
                    cursor: 'pointer',
                  }}
                />
                <input
                  className="input"
                  value={current.colors[k]}
                  onChange={(e) => setColor(k, e.target.value)}
                  style={{ flex: 1, fontFamily: 'var(--mono)' }}
                />
              </div>
            </label>
          ))}
        </div>
      </div>

      <div className="card">
        <h2 style={{ margin: 0 }}>Typography</h2>
        <div className="row" style={{ marginTop: 12, gap: 16 }}>
          <label style={{ flex: 2, minWidth: 240 }}>
            <span>Font pair (Google Fonts)</span>
            <select
              className="input"
              value={currentPairId}
              onChange={(e) => {
                if (e.target.value === 'custom') return;
                setFontPair(e.target.value);
              }}
            >
              {currentPairId === 'custom' && <option value="custom">(custom)</option>}
              {FONT_PAIRS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label style={{ flex: 1, minWidth: 160 }}>
            <span>Heading style</span>
            <select
              className="input"
              value={current.heading_style}
              onChange={(e) =>
                setField('heading_style', e.target.value as Theme['heading_style'])
              }
            >
              <option value="serif">Serif (elegant)</option>
              <option value="sans">Sans (modern)</option>
              <option value="mixed">Mixed (balanced)</option>
            </select>
          </label>
        </div>
        <div className="row" style={{ marginTop: 12, gap: 16 }}>
          <label style={{ flex: 1, minWidth: 160 }}>
            <span>Border radius</span>
            <select
              className="input"
              value={current.radius}
              onChange={(e) => setField('radius', e.target.value as Theme['radius'])}
            >
              <option value="none">None (sharp)</option>
              <option value="subtle">Subtle (4px)</option>
              <option value="rounded">Rounded (10px)</option>
            </select>
          </label>
          <label style={{ flex: 1, minWidth: 160 }}>
            <span>Container width</span>
            <select
              className="input"
              value={current.container}
              onChange={(e) => setField('container', e.target.value as Theme['container'])}
            >
              <option value="narrow">Narrow (880px)</option>
              <option value="default">Default (1120px)</option>
              <option value="wide">Wide (1320px)</option>
            </select>
          </label>
        </div>
      </div>

      <div className="card">
        <h2 style={{ margin: 0 }}>Preview</h2>
        <p className="dim small" style={{ marginTop: 4 }}>
          Live sandbox — loads Google Fonts and applies theme CSS vars. Final rendered
          site will look identical once you Deploy.
        </p>
        <ThemePreview theme={current} />
        <PreviewFrame theme={current} />
      </div>
    </div>
  );
}

/**
 * srcDoc-backed iframe preview. Fully sandboxed (no scripts) and scoped so
 * the admin's own stylesheet doesn't leak in. Re-computes when theme changes.
 *
 * UX 8: the iframe carries a `key` derived from a cheap hash of the theme.
 * Without it, some browsers (notably Chromium) keep the previous document
 * tree around when srcDoc updates rapidly — font + color changes in the
 * Design tab would not be visible until a hard reload. Keying on the theme
 * forces React to unmount and remount the iframe element on every change,
 * guaranteeing a fresh document load within one render tick.
 */
function PreviewFrame({ theme }: { theme: Theme }) {
  const srcDoc = useMemo(() => buildPreviewHtml(theme), [theme]);
  const themeKey = useMemo(() => hashTheme(theme), [theme]);
  return (
    <iframe
      key={themeKey}
      title="Theme preview"
      sandbox=""
      srcDoc={srcDoc}
      style={{
        width: '100%',
        height: 520,
        marginTop: 16,
        border: '1px solid var(--border)',
        borderRadius: 8,
        background: '#fff',
        display: 'block',
      }}
    />
  );
}

/**
 * Stable-ish identity for a Theme, used as an iframe remount key. Doesn't
 * need to be cryptographic; it just needs to change whenever anything in
 * the theme changes.
 */
function hashTheme(theme: Theme): string {
  try {
    return JSON.stringify(theme);
  } catch {
    return String(Date.now());
  }
}

function buildPreviewHtml(theme: Theme): string {
  const fontLink = theme.fonts.google_import
    ? `<link rel="preconnect" href="https://fonts.googleapis.com" />
       <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
       <link rel="stylesheet" href="${escapeAttr(theme.fonts.google_import)}" />`
    : '';
  const radius =
    theme.radius === 'none' ? '0px' : theme.radius === 'subtle' ? '4px' : '10px';
  const container =
    theme.container === 'narrow' ? '880px' : theme.container === 'wide' ? '1320px' : '1120px';
  // Mirror renderer/theme.ts colour derivation: dark/light aware hero +
  // footer backgrounds so the admin preview lines up with the deployed
  // page. Stage 3b BUG B.
  const bgRgb = hexToRgb(theme.colors.background) ?? { r: 255, g: 255, b: 255 };
  const lum = (0.299 * bgRgb.r + 0.587 * bgRgb.g + 0.114 * bgRgb.b) / 255;
  const dark = lum < 0.5;
  const heroBg = dark ? theme.colors.surface : theme.colors.primary;
  const heroFg = luminanceOf(heroBg) < 0.55 ? '#ffffff' : '#111111';
  const heroSub = dark ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.86)';
  const footerBg = dark ? theme.colors.surface : theme.colors.secondary;
  const footerFg = dark ? theme.colors.text : '#f7f9fc';
  const headingColor = dark ? theme.colors.text : theme.colors.primary;
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" />
${fontLink}
<style>
:root {
  --color-primary: ${theme.colors.primary};
  --color-secondary: ${theme.colors.secondary};
  --color-accent: ${theme.colors.accent};
  --color-background: ${theme.colors.background};
  --color-surface: ${theme.colors.surface};
  --color-text: ${theme.colors.text};
  --color-heading: ${headingColor};
  --color-hero-bg: ${heroBg};
  --color-hero-fg: ${heroFg};
  --color-hero-sub: ${heroSub};
  --color-footer-bg: ${footerBg};
  --color-footer-fg: ${footerFg};
  --font-heading: ${theme.fonts.heading_family};
  --font-body: ${theme.fonts.body_family};
  --radius: ${radius};
  --container: ${container};
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--color-background); color: var(--color-text); font-family: var(--font-body); line-height: 1.6; }
.wrap { max-width: var(--container); margin: 0 auto; padding: 2rem 1.25rem; }
h1, h2, h3 { font-family: var(--font-heading); color: var(--color-heading); letter-spacing: -0.01em; margin: 0 0 0.5em; }
h1 { font-size: clamp(2rem, 5vw, 3.25rem); line-height: 1.1; }
h2 { font-size: 1.5rem; margin-top: 1.5rem; }
p { margin: 0 0 1em; }
.hero { padding: 3rem 1.5rem; border-radius: var(--radius); background: var(--color-hero-bg); color: var(--color-hero-fg); margin-bottom: 2rem; }
.hero h1 { color: var(--color-hero-fg); }
.hero p { color: var(--color-hero-sub); margin-bottom: 0; }
.btn { display: inline-block; padding: 10px 18px; border-radius: var(--radius); font-weight: 600; font-size: .92rem; margin-right: 8px; text-decoration: none; }
.btn-primary { background: var(--color-primary); color: var(--color-background); }
.btn-outline { border: 1px solid var(--color-primary); color: var(--color-primary); background: transparent; }
.doc { background: var(--color-surface); border: 1px solid rgba(0,0,0,0.08); border-radius: var(--radius); padding: 14px 16px; display: flex; gap: 12px; align-items: center; margin-bottom: 8px; }
.badge { font-size: .7rem; font-weight: 700; letter-spacing: .06em; color: var(--color-accent); border: 1px solid var(--color-accent); padding: 2px 6px; border-radius: calc(var(--radius) * 0.6); }
.title { font-weight: 600; flex: 1; }
.meta { color: rgba(0,0,0,.5); font-size: .85rem; }
.card { background: var(--color-surface); border: 1px solid rgba(0,0,0,0.08); border-radius: var(--radius); padding: 1.25rem; margin-bottom: 1rem; }
.footer { background: var(--color-footer-bg); color: var(--color-footer-fg); padding: 1.5rem; border-radius: var(--radius); margin-top: 2rem; }
.footer p { margin: 0; opacity: 0.85; }
</style>
</head>
<body>
<div class="wrap">
<section class="hero">
  <h1>Regulatory Filing Portal</h1>
  <p>Disclosures, filings, and investor communications for ${escapeText(theme.preset ?? 'the fund')}.</p>
</section>

<h2>Actions</h2>
<p>
  <a class="btn btn-primary" href="#">Download prospectus</a>
  <a class="btn btn-outline" href="#">Contact us</a>
</p>

<h2>Documents</h2>
<div class="doc"><span class="badge">PDF</span><span class="title">Q3 2026 Quarterly Report</span><span class="meta">2026-04-01 · 1.2 MB</span></div>
<div class="doc"><span class="badge">PDF</span><span class="title">Annual Statement 2025</span><span class="meta">2026-01-14 · 2.8 MB</span></div>
<div class="doc"><span class="badge">PDF</span><span class="title">Articles of Association</span><span class="meta">2024-06-30 · 410 KB</span></div>

<h2>About</h2>
<div class="card">
  <p>Body text in ${escapeText(theme.fonts.body_family.split(',')[0])}. Headings in ${escapeText(theme.fonts.heading_family.split(',')[0])}. The combination is tested for readability across devices and is commonly used in professional financial communications.</p>
</div>

<div class="footer">
  <p>Footer colour is theme-aware: dark themes use the surface tone, light themes use the secondary corporate colour.</p>
</div>
</div>
</body></html>`;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const v = parseInt(h, 16);
  return { r: (v >> 16) & 0xff, g: (v >> 8) & 0xff, b: v & 0xff };
}
function luminanceOf(hex: string): number {
  const c = hexToRgb(hex);
  if (!c) return 1;
  return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
}

function escapeAttr(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}
function escapeText(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
}

function ThemePreview({ theme }: { theme: Theme }) {
  const radius = theme.radius === 'none' ? 0 : theme.radius === 'subtle' ? 4 : 10;
  // Inline style block isolates the preview from admin globals.
  return (
    <div
      style={{
        marginTop: 12,
        padding: 24,
        borderRadius: radius,
        background: theme.colors.background,
        color: theme.colors.text,
        fontFamily: theme.fonts.body_family,
        border: '1px solid var(--border)',
      }}
    >
      <h1
        style={{
          fontFamily: theme.fonts.heading_family,
          color: theme.colors.primary,
          margin: '0 0 .35em',
          fontSize: '2rem',
          lineHeight: 1.1,
        }}
      >
        Regulatory Filing Portal
      </h1>
      <p style={{ color: theme.colors.text, opacity: 0.8, margin: '0 0 1rem' }}>
        Disclosures, filings, and investor communications.
      </p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <span
          style={{
            background: theme.colors.primary,
            color: theme.colors.background,
            padding: '8px 14px',
            borderRadius: radius,
            fontWeight: 600,
            fontSize: '.9rem',
          }}
        >
          Primary action
        </span>
        <span
          style={{
            background: 'transparent',
            color: theme.colors.primary,
            border: `1px solid ${theme.colors.primary}`,
            padding: '8px 14px',
            borderRadius: radius,
            fontWeight: 500,
            fontSize: '.9rem',
          }}
        >
          Secondary
        </span>
      </div>
      <div
        style={{
          background: theme.colors.surface,
          padding: 14,
          borderRadius: radius,
          border: '1px solid rgba(0,0,0,0.08)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <span
          style={{
            fontSize: '.7rem',
            fontWeight: 700,
            letterSpacing: '.06em',
            color: theme.colors.accent,
            border: `1px solid ${theme.colors.accent}`,
            padding: '2px 6px',
            borderRadius: radius / 2,
          }}
        >
          PDF
        </span>
        <span style={{ fontWeight: 500 }}>Q3 2026 Quarterly Report</span>
      </div>
    </div>
  );
}
