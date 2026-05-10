#!/usr/bin/env node
/**
 * Offline preview CLI. Renders a sample SiteConfig with each of the 5 named
 * preset themes into /tmp/ff-preview-<preset-slug>.html for visual inspection.
 *
 * Usage:
 *   cd vms/renderer && node dist/preview-cli.js
 *
 * No host-api, no assets, no filesystem lookups — just the App + theme +
 * styles pipeline. Handy for eyeballing the design system without deploying.
 */

import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SiteConfig, Theme, AnyBlock } from '../../../shared/blocks';
import { PRESET_NAMES, THEME_PRESETS } from '../../../shared/theme-presets';
import { App } from './App';
import { BASE_CSS } from './styles';
import { themeToCss, themeFontLinks } from './theme';
import { pickLocale } from './i18n';

function demoBlocks(): AnyBlock[] {
  return [
    {
      id: 'nav',
      type: 'navigation',
      order: 0,
      anchor_id: 'top',
      visible: true,
      style: { padding: 'md' },
      title: 'Falcon Fund III SPV',
      menu: [
        { label: 'About', anchor: 'about' },
        { label: 'Documents', anchor: 'docs' },
        { label: 'News', anchor: 'news' },
        { label: 'Contacts', anchor: 'contacts' },
      ],
      phone: '+44 20 7000 0000',
    },
    {
      id: 'hero',
      type: 'hero',
      order: 1,
      anchor_id: 'hero',
      visible: true,
      style: { padding: 'lg' },
      title: 'Regulatory Filing Portal',
      legal_subtitle: 'Authorised and regulated. Past performance is not indicative of future results.',
      bg_color: '#2c3648',
    },
    {
      id: 'activity',
      type: 'activity',
      order: 2,
      anchor_id: 'about',
      visible: true,
      style: { padding: 'md' },
      heading: 'About the fund',
      rich_text: '<p>Falcon Fund III is a closed-end investment vehicle focused on long-dated infrastructure assets across Western Europe.</p>',
      bullets: [
        'Target internal rate of return: 10–12%',
        'Investment horizon: 7–10 years',
        'Quarterly investor reporting',
        'Audited annually by independent third party',
      ],
    },
    {
      id: 'docs',
      type: 'documents',
      order: 3,
      anchor_id: 'docs',
      visible: true,
      style: { padding: 'md' },
      title: 'Investor documents',
      rows: [
        { id: 'q3-report', title: 'Q3 2026 Quarterly Report', file_ref: 'q3-report', date: '2026-04-01', size: 1_212_940, mime: 'application/pdf' },
        { id: 'annual',    title: 'Annual Statement 2025',    file_ref: 'annual',    date: '2026-01-14', size: 2_843_012, mime: 'application/pdf' },
        { id: 'aoa',       title: 'Articles of Association',   file_ref: 'aoa',       date: '2024-06-30', size: 420_912,   mime: 'application/pdf' },
        { id: 'prospectus',title: 'Prospectus v2',             file_ref: 'prospectus',date: '2024-06-30', size: 8_912_040, mime: 'application/pdf' },
      ],
    },
    {
      id: 'news',
      type: 'news',
      order: 4,
      anchor_id: 'news',
      visible: true,
      style: { padding: 'md' },
      title: 'News',
      rows: [
        { date: '2026-04-10', summary: 'Board approves Q1 distribution',           external_link: 'https://example.com/1' },
        { date: '2026-03-18', summary: 'New independent director appointed',       external_link: 'https://example.com/2' },
        { date: '2026-02-02', summary: 'Annual investor letter published',         external_link: 'https://example.com/3' },
      ],
    },
    {
      id: 'faq',
      type: 'accordion',
      order: 5,
      anchor_id: 'faq',
      visible: true,
      style: { padding: 'md' },
      title: 'Frequently asked questions',
      items: [
        { question: 'How do I subscribe?', answer: '<p>Subscription is open to qualified investors only. Please contact our IR team.</p>' },
        { question: 'Where are the fund accounts audited?', answer: '<p>Independent audit performed annually by KPMG LLP.</p>' },
        { question: 'What is the minimum ticket?', answer: '<p>USD 250,000 for individual qualified investors; USD 1m for institutions.</p>' },
      ],
    },
    {
      id: 'contacts',
      type: 'contacts',
      order: 6,
      anchor_id: 'contacts',
      visible: true,
      style: { padding: 'md' },
      address: '10 Finsbury Square, London EC2A 1AF, United Kingdom',
      phone: '+44 20 7000 0000',
      email: 'investors@example.com',
      hours: 'Mon–Fri 09:00–18:00 GMT',
    },
    {
      id: 'footer',
      type: 'footer',
      order: 7,
      anchor_id: 'footer',
      visible: true,
      style: { padding: 'md' },
      col1: { heading: 'Falcon Fund III SPV', rich_text: '<p>A closed-end investment vehicle.</p>' },
      col2: { heading: 'Legal',                rich_text: '<p><a href="#">Terms</a><br/><a href="#">Privacy</a><br/><a href="#">Disclosures</a></p>' },
      col3: { heading: 'Contact',              rich_text: '<p>investors@example.com<br/>+44 20 7000 0000</p>' },
    },
  ];
}

function buildHtml(config: SiteConfig, body: string): string {
  const theme: Theme = config.theme!;
  const fontLinks = themeFontLinks(theme);
  const hero = config.blocks.find((b) => b.type === 'hero') as any;
  const title = pickLocale(hero?.title, 'en', 'en') || config.slug;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title} — ${theme.preset ?? ''}</title>
  ${fontLinks}
  <style data-ff="theme">${themeToCss(theme)}</style>
  <style data-ff="base">${BASE_CSS}</style>
</head>
<body>
  ${body}
</body>
</html>
`;
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

async function main() {
  const outDir = process.env.FF_PREVIEW_OUT_DIR || '/tmp';
  const now = new Date().toISOString();
  for (const name of PRESET_NAMES) {
    const theme = THEME_PRESETS[name];
    const config: SiteConfig = {
      slug: `preview-${slugify(name)}`,
      schema_version: 2,
      version: 1,
      created_at: now,
      updated_at: now,
      theme,
      blocks: demoBlocks(),
    };
    // Assets aren't wired in preview mode — stub.
    const assetUrl = (_ref?: string) => undefined;
    const body = renderToStaticMarkup(React.createElement(App, { config, assetUrl }));
    const html = buildHtml(config, body);
    const file = path.join(outDir, `ff-preview-${slugify(name)}.html`);
    await fsp.writeFile(file, html, 'utf8');
    process.stdout.write(`wrote ${file}\n`);
  }

  // Sanity preview for schema v1 (no theme field). Should render using the
  // DEFAULT_THEME ("Classic Corporate") back-fill from resolveTheme(). This
  // is the regression guard against "v1 users get an unstyled page" after v2.
  const v1Config: SiteConfig = {
    slug: 'preview-v1-no-theme',
    schema_version: 1,
    version: 1,
    created_at: now,
    updated_at: now,
    // intentionally no .theme — exercises resolveTheme back-fill
    blocks: demoBlocks(),
  };
  const assetUrl = (_ref?: string) => undefined;
  const body = renderToStaticMarkup(React.createElement(App, { config: v1Config, assetUrl }));
  // Explicitly *don't* assert theme!; buildHtml below would dereference
  // config.theme with ! and crash on v1. Build a v1-safe HTML header that
  // uses resolveTheme like cli.ts does.
  const { resolveTheme } = await import('./theme');
  const theme = resolveTheme(v1Config.theme);
  const fontLinks = themeFontLinks(theme);
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>v1 config (no theme) — back-filled ${theme.preset ?? ''}</title>
  ${fontLinks}
  <style data-ff="theme">${themeToCss(theme)}</style>
  <style data-ff="base">${BASE_CSS}</style>
</head>
<body>
  ${body}
</body>
</html>
`;
  const v1File = path.join(outDir, 'ff-preview-v1-no-theme.html');
  await fsp.writeFile(v1File, html, 'utf8');
  process.stdout.write(`wrote ${v1File}\n`);
}

main().catch((e) => {
  process.stderr.write(`preview_failed: ${e instanceof Error ? e.stack || e.message : String(e)}\n`);
  process.exit(1);
});
