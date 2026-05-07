#!/usr/bin/env node
// node renderer/dist/cli.js <slug>
// Reads /var/sites/<slug>/config.json, renders each block to HTML via React, copies assets
// and documents metadata into /var/www/<slug>.new/, and symlinks the shared PDF.js viewer.
//
// Stage 3d — if the config declares multiple `languages`, the CLI emits one
// HTML output per language: `<slug>.new/index.html` for the default language
// and `<slug>.new/<lang>/index.html` for every additional code. Nginx
// (bootstrap.sh) resolves `?lang=<code>` to the matching per-language file.

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SiteConfig } from '../../../shared/blocks';
import { SUPPORTED_SCHEMA_VERSIONS } from '../../../shared/blocks';
import { App } from './App';
import { BASE_CSS } from './styles';
import { themeToCss, themeFontLinks, resolveTheme } from './theme';
import { pickLocale, resolveLanguages } from './i18n';

export { buildHtml };

const SITES_DIR = process.env.FF_SITES_DIR || '/var/sites';
const WWW_DIR = process.env.FF_WWW_DIR || '/var/www';
const SHARED_PDF_VIEWER = process.env.FF_PDF_VIEWER_DIR || '/var/sites/_shared/pdf-viewer';

async function main() {
  const slug = process.argv[2];
  if (!slug) {
    process.stderr.write('usage: cli.js <slug>\n');
    process.exit(2);
  }
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug)) {
    process.stderr.write(`invalid_slug: ${slug}\n`);
    process.exit(2);
  }

  const siteRoot = path.join(SITES_DIR, slug);
  const configPath = path.join(siteRoot, 'config.json');
  const assetsDir = path.join(siteRoot, 'assets');
  const raw = await fsp.readFile(configPath, 'utf8');
  const config = JSON.parse(raw) as SiteConfig;

  if (!(SUPPORTED_SCHEMA_VERSIONS as readonly number[]).includes(config.schema_version)) {
    process.stderr.write(
      `schema_version_unsupported: got ${config.schema_version} expected one of ${SUPPORTED_SCHEMA_VERSIONS.join(',')}\n`
    );
    process.exit(3);
  }

  const outRoot = path.join(WWW_DIR, `${slug}.new`);
  // Reset <slug>.new before writing (in case of partial prior run).
  await fsp.rm(outRoot, { recursive: true, force: true });
  await fsp.mkdir(outRoot, { recursive: true });

  // Build asset map: logical ref -> URL path under /assets/.
  const assetMap = new Map<string, string>();
  try {
    const entries = await fsp.readdir(assetsDir, { withFileTypes: true });
    const outAssetsDir = path.join(outRoot, 'assets');
    await fsp.mkdir(outAssetsDir, { recursive: true });
    for (const e of entries) {
      if (!e.isFile()) continue;
      const base = e.name.replace(/\.[^.]+$/, '');
      assetMap.set(base, `/assets/${e.name}`);
      assetMap.set(e.name, `/assets/${e.name}`);
      await fsp.copyFile(path.join(assetsDir, e.name), path.join(outAssetsDir, e.name));
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }

  const assetUrl = (ref?: string): string | undefined => {
    if (!ref) return undefined;
    return assetMap.get(ref) ?? undefined;
  };

  // v0.0.48 — favicon resolution. Three layers, first hit wins:
  //   1. Per-site asset named "favicon" (any image extension uploaded by
  //      the operator in the editor). This is the most-specific override.
  //   2. Bundled default at vms/renderer/assets/default-favicon.svg —
  //      shipped with the renderer so every fresh site has *something*
  //      until the operator picks their own.
  // The chosen file is copied to <slug>.new/<filename> and buildHtml
  // emits <link rel="icon" href="/<filename>"> via config.__faviconHref.
  const RENDERER_DEFAULTS = path.resolve(__dirname, '..', 'assets');
  const faviconAssetExtensions = ['svg', 'png', 'ico', 'webp', 'jpg', 'jpeg'];
  let faviconHref: string | undefined;
  // (1) per-site asset
  for (const ext of faviconAssetExtensions) {
    const ref = assetMap.get(`favicon.${ext}`) ?? assetMap.get('favicon');
    if (ref) { faviconHref = ref; break; }
  }
  // (2) default
  if (!faviconHref) {
    const def = path.join(RENDERER_DEFAULTS, 'default-favicon.svg');
    if (fs.existsSync(def)) {
      const dst = path.join(outRoot, 'favicon.svg');
      await fsp.copyFile(def, dst);
      faviconHref = '/favicon.svg';
    }
  }
  (config as any).__faviconHref = faviconHref;

  // Stage 3b (BUG A): tokens are minted on demand by the viewer now, not
  // baked into the HTML at render time. This removes the 60s-TTL race that
  // caused the blank-canvas symptom (screenshot 2026-04-22 21:50:21). See
  // vms/pdf-viewer/viewer.html and the public GET
  // /sites/<slug>/documents/<id>/token handler in host-api.

  // Stage 3d — resolve the language list once. For a single-language site
  // this loops exactly once and writes `<slug>.new/index.html`, which is
  // byte-equivalent to the pre-3d output. For multi-language sites we
  // additionally emit `<slug>.new/<lang>/index.html` per extra language.
  const { languages, defaultLanguage } = resolveLanguages(config);
  let wrote = 0;
  for (const lang of languages) {
    const body = renderToStaticMarkup(
      React.createElement(App, { config, assetUrl, lang })
    );
    const html = buildHtml(config, body, lang);
    const outFile = lang === defaultLanguage
      ? path.join(outRoot, 'index.html')
      : path.join(outRoot, lang, 'index.html');
    await fsp.mkdir(path.dirname(outFile), { recursive: true });
    await fsp.writeFile(outFile, html, { mode: 0o644 });
    wrote++;
  }

  // Wire up PDF.js viewer. We symlink the shared dir if it exists; otherwise write a stub
  // viewer so links don't 404 during dev.
  const viewerDir = path.join(outRoot, '_pdf');
  if (fs.existsSync(SHARED_PDF_VIEWER)) {
    try {
      await fsp.symlink(SHARED_PDF_VIEWER, viewerDir, 'dir');
    } catch (e) {
      // Fallback: copy the directory contents.
      await copyDir(SHARED_PDF_VIEWER, viewerDir);
    }
  } else {
    await fsp.mkdir(viewerDir, { recursive: true });
    await fsp.writeFile(path.join(viewerDir, 'viewer.html'), stubViewerHtml(slug), { mode: 0o644 });
  }

  // Write a small documents index so PDF.js viewer can render titles etc.
  // Stage 3d — resolve each title against the default language so the viewer
  // side panel stays readable without having to understand LocalizedText.
  const docsManifest = (config.blocks || [])
    .filter((b: any) => b.type === 'documents')
    .flatMap((b: any) => b.rows || [])
    .map((r: any) => ({ id: r.id, title: pickLocale(r.title, defaultLanguage, defaultLanguage) }));
  await fsp.writeFile(
    path.join(viewerDir, 'documents.json'),
    JSON.stringify({ slug, documents: docsManifest }, null, 2),
    { mode: 0o644 },
  );

  process.stdout.write(`rendered slug=${slug} blocks=${config.blocks.length} langs=${languages.length} wrote=${wrote} out=${outRoot}\n`);
}

function buildHtml(config: SiteConfig, body: string, lang: string = 'en'): string {
  // Stage 3d — <title> picks up the localised hero/nav title in the target
  // language; `<html lang="...">` reflects the rendered language so
  // assistive tech + the browser's lang-hinting work correctly.
  const { defaultLanguage } = resolveLanguages(config);
  const hero = config.blocks.find((b: any) => b.type === 'hero') as any;
  const nav = config.blocks.find((b: any) => b.type === 'navigation') as any;
  const rawTitle =
    pickLocale(hero?.title, lang, defaultLanguage) ||
    pickLocale(nav?.title, lang, defaultLanguage) ||
    config.slug;
  const title = escapeHtml(rawTitle);
  // v1 configs lack a theme — resolveTheme back-fills DEFAULT_THEME.
  const theme = resolveTheme(config.theme);
  const fontLinks = themeFontLinks(theme);
  // Emit the theme :root block _before_ BASE_CSS so BASE_CSS var() references
  // resolve to theme values. We keep them in separate <style> tags to make
  // the intent obvious when inspecting rendered HTML.
  // v0.0.48 — favicon link. The CLI copies either an operator-uploaded
  // asset named "favicon.<ext>" or the bundled default into <slug>.new/
  // (see resolveFaviconHref in main()). When nothing is wired the link
  // is omitted; nginx returns 404 for /favicon.svg and the browser
  // shows the platform default. That's strictly better than emitting a
  // dead <link> that flashes a broken-icon glyph in some browsers.
  const faviconHref = (config as any).__faviconHref as string | undefined;
  const faviconLink = faviconHref
    ? `<link rel="icon" href="${escapeHtml(faviconHref)}" />`
    : '';
  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
  ${faviconLink}
  <meta name="generator" content="ff-renderer/0.3.0" />
  <meta name="ff-schema-version" content="${config.schema_version}" />
  <meta name="ff-site-version" content="${config.version}" />
  <meta name="ff-theme-preset" content="${escapeHtml(theme.preset ?? '')}" />
  <meta name="ff-lang" content="${escapeHtml(lang)}" />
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

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

async function copyDir(src: string, dst: string): Promise<void> {
  await fsp.mkdir(dst, { recursive: true });
  const entries = await fsp.readdir(src, { withFileTypes: true });
  for (const e of entries) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) await copyDir(s, d);
    else if (e.isSymbolicLink()) {
      const target = await fsp.readlink(s);
      await fsp.symlink(target, d);
    } else {
      await fsp.copyFile(s, d);
    }
  }
}

// Fallback viewer when pdfjs-dist isn't present. Mints a token on load
// (same flow as vms/pdf-viewer/viewer.html) and hands it to the browser's
// built-in PDF engine. Used only on hosts where bootstrap's pdfjs step
// didn't run; in production we ship our custom viewer.html instead.
function stubViewerHtml(slug: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Document</title>
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <style>html,body{margin:0;height:100%}#frame{width:100%;height:100vh;border:0}#err{padding:1rem;font-family:system-ui,sans-serif;color:#800}</style>
</head>
<body>
<embed id="frame" type="application/pdf" />
<div id="err" hidden></div>
<script>
(async () => {
  const q = new URLSearchParams(location.search);
  const id = q.get('id');
  const slug = q.get('slug') || ${JSON.stringify(slug)};
  const err = document.getElementById('err');
  function showErr(m){ document.getElementById('frame').remove(); err.hidden = false; err.textContent = m; }
  if (!id) { showErr('missing document id'); return; }
  try {
    const r = await fetch('/sites/' + encodeURIComponent(slug) + '/documents/' + encodeURIComponent(id) + '/token', { credentials: 'same-origin' });
    if (!r.ok) { showErr('Could not mint token (' + r.status + ')'); return; }
    const body = await r.json();
    const token = body.token;
    if (!token) { showErr('Token mint returned no token.'); return; }
    document.getElementById('frame').src =
      '/pdf-stream?t=' + encodeURIComponent(token) + '&id=' + encodeURIComponent(id) + '&slug=' + encodeURIComponent(slug);
  } catch (e) {
    showErr('Token mint network error: ' + (e && e.message || e));
  }
})();
</script>
</body>
</html>
`;
}

main().catch((e) => {
  process.stderr.write(`renderer_failed: ${e instanceof Error ? e.stack || e.message : String(e)}\n`);
  process.exit(1);
});
