#!/usr/bin/env node
"use strict";
// node renderer/dist/cli.js <slug>
// Reads /var/sites/<slug>/config.json, renders each block to HTML via React, copies assets
// and documents metadata into /var/www/<slug>.new/, and symlinks the shared PDF.js viewer.
//
// Stage 3d — if the config declares multiple `languages`, the CLI emits one
// HTML output per language: `<slug>.new/index.html` for the default language
// and `<slug>.new/<lang>/index.html` for every additional code. Nginx
// (bootstrap.sh) resolves `?lang=<code>` to the matching per-language file.
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildHtml = buildHtml;
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const React = __importStar(require("react"));
const server_1 = require("react-dom/server");
const blocks_1 = require("../../../shared/blocks");
const App_1 = require("./App");
const styles_1 = require("./styles");
const theme_1 = require("./theme");
const i18n_1 = require("./i18n");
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
    const config = JSON.parse(raw);
    if (!blocks_1.SUPPORTED_SCHEMA_VERSIONS.includes(config.schema_version)) {
        process.stderr.write(`schema_version_unsupported: got ${config.schema_version} expected one of ${blocks_1.SUPPORTED_SCHEMA_VERSIONS.join(',')}\n`);
        process.exit(3);
    }
    const outRoot = path.join(WWW_DIR, `${slug}.new`);
    // Reset <slug>.new before writing (in case of partial prior run).
    await fsp.rm(outRoot, { recursive: true, force: true });
    await fsp.mkdir(outRoot, { recursive: true });
    // Build asset map: logical ref -> URL path under /assets/.
    //
    // The host-api asset upload route returns the host-side ABSOLUTE path
    // (e.g. `/var/sites/<slug>/assets/foo.png`) and admin stores that string
    // verbatim in `bg_image_ref` / `gallery.items[].ref` / `logos.items[].ref`.
    // We therefore key the map by every plausible form (basename without
    // extension, filename, full absolute path) so block authors can reference
    // assets by whichever shape their save path produced. `assetUrl` then does
    // a final `path.basename` fallback for any unanticipated ref shape.
    const assetMap = new Map();
    try {
        const entries = await fsp.readdir(assetsDir, { withFileTypes: true });
        const outAssetsDir = path.join(outRoot, 'assets');
        await fsp.mkdir(outAssetsDir, { recursive: true });
        for (const e of entries) {
            if (!e.isFile())
                continue;
            const base = e.name.replace(/\.[^.]+$/, '');
            const url = `/assets/${e.name}`;
            assetMap.set(base, url);
            assetMap.set(e.name, url);
            // v0.0.x — also map the host-side absolute path that the upload route
            // returns. Without this, refs like `/var/sites/home/assets/foo.png`
            // resolved to `undefined`, leaving Hero/Gallery/Logos with no images.
            assetMap.set(path.join(assetsDir, e.name), url);
            const dst = path.join(outAssetsDir, e.name);
            await fsp.copyFile(path.join(assetsDir, e.name), dst);
            // v0.0.108 — uploaded source assets land in /var/sites/<slug>/assets
            // as 0640 ff-host:ff-host (the upload route's umask). copyFile
            // preserves that mode, but nginx runs as www-data (not in
            // ff-host) and 403'd every asset. Force 0644 on the copy in
            // /var/www/<slug>/assets so the public webroot is world-readable.
            // Source files keep their tighter permissions.
            await fsp.chmod(dst, 0o644);
        }
    }
    catch (e) {
        if (e.code !== 'ENOENT')
            throw e;
    }
    const assetUrl = (ref) => {
        if (!ref)
            return undefined;
        const direct = assetMap.get(ref);
        if (direct)
            return direct;
        // Fallback: refs sometimes come in as absolute paths, host-relative paths,
        // or paths with `..` segments. `path.basename` collapses all of these to
        // the on-disk filename which is one of the keys we indexed above.
        const base = path.basename(ref);
        return assetMap.get(base) ?? undefined;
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
    let faviconHref;
    // (1) per-site asset
    for (const ext of faviconAssetExtensions) {
        const ref = assetMap.get(`favicon.${ext}`) ?? assetMap.get('favicon');
        if (ref) {
            faviconHref = ref;
            break;
        }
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
    config.__faviconHref = faviconHref;
    // Stage 3b (BUG A): tokens are minted on demand by the viewer now, not
    // baked into the HTML at render time. This removes the 60s-TTL race that
    // caused the blank-canvas symptom (screenshot 2026-04-22 21:50:21). See
    // vms/pdf-viewer/viewer.html and the public GET
    // /sites/<slug>/documents/<id>/token handler in host-api.
    // Stage 3d — resolve the language list once. For a single-language site
    // this loops exactly once and writes `<slug>.new/index.html`, which is
    // byte-equivalent to the pre-3d output. For multi-language sites we
    // additionally emit `<slug>.new/<lang>/index.html` per extra language.
    const { languages, defaultLanguage } = (0, i18n_1.resolveLanguages)(config);
    let wrote = 0;
    for (const lang of languages) {
        const body = (0, server_1.renderToStaticMarkup)(React.createElement(App_1.App, { config, assetUrl, lang }));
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
        }
        catch (e) {
            // Fallback: copy the directory contents.
            await copyDir(SHARED_PDF_VIEWER, viewerDir);
        }
    }
    else {
        await fsp.mkdir(viewerDir, { recursive: true });
        await fsp.writeFile(path.join(viewerDir, 'viewer.html'), stubViewerHtml(slug), { mode: 0o644 });
    }
    // Write a small documents index so PDF.js viewer can render titles etc.
    // Stage 3d — resolve each title against the default language so the viewer
    // side panel stays readable without having to understand LocalizedText.
    const docsManifest = (config.blocks || [])
        .filter((b) => b.type === 'documents')
        .flatMap((b) => b.rows || [])
        .map((r) => ({ id: r.id, title: (0, i18n_1.pickLocale)(r.title, defaultLanguage, defaultLanguage) }));
    await fsp.writeFile(path.join(viewerDir, 'documents.json'), JSON.stringify({ slug, documents: docsManifest }, null, 2), { mode: 0o644 });
    // v0.0.127 — emit /robots.txt and /sitemap.xml at the site root.
    // nginx serves <slug>.new/robots.txt directly (no host-api round-trip),
    // so search engines and SEO tools see the right policy on first hit.
    // Both honour SiteConfig.seo (custom robots directive, canonical URL).
    await fsp.writeFile(path.join(outRoot, 'robots.txt'), buildRobotsTxt(config), { mode: 0o644 });
    await fsp.writeFile(path.join(outRoot, 'sitemap.xml'), buildSitemapXml(config, languages, defaultLanguage), { mode: 0o644 });
    process.stdout.write(`rendered slug=${slug} blocks=${config.blocks.length} langs=${languages.length} wrote=${wrote} out=${outRoot}\n`);
}
function buildRobotsTxt(config) {
    const seo = config.seo || {};
    const robots = typeof seo.robots === 'string' ? seo.robots.toLowerCase() : '';
    const isNoIndex = /\bnoindex\b/.test(robots);
    const lines = [];
    lines.push('# Generated by ff-renderer. Override SiteConfig.seo.robots in admin to change policy.');
    lines.push('User-agent: *');
    if (isNoIndex) {
        lines.push('Disallow: /');
    }
    else {
        lines.push('Allow: /');
        // Block the per-doc PDF stream by default — it's bearer-token-gated and
        // doesn't deserve to be crawled.
        lines.push('Disallow: /pdf-stream');
        lines.push('Disallow: /pdf-page');
        lines.push('Disallow: /_pdf/');
        lines.push('Disallow: /_visit');
        if (typeof seo.canonical_url === 'string' && seo.canonical_url.trim()) {
            const base = seo.canonical_url.replace(/\/$/, '');
            lines.push(`Sitemap: ${base}/sitemap.xml`);
        }
        else {
            lines.push('Sitemap: /sitemap.xml');
        }
    }
    return lines.join('\n') + '\n';
}
function buildSitemapXml(config, languages, defaultLanguage) {
    const seo = config.seo || {};
    const robots = typeof seo.robots === 'string' ? seo.robots.toLowerCase() : '';
    const isNoIndex = /\bnoindex\b/.test(robots);
    const lastmod = (config.updated_at || new Date().toISOString()).slice(0, 10);
    const baseRaw = typeof seo.canonical_url === 'string' ? seo.canonical_url.trim() : '';
    const base = baseRaw ? baseRaw.replace(/\/$/, '') : '';
    if (isNoIndex) {
        // Empty but valid — search engines that fetch sitemap.xml on a
        // noindex'd site shouldn't crawl anything.
        return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n';
    }
    const urls = [];
    for (const lang of languages) {
        const path = lang === defaultLanguage ? '/' : `/${lang}/`;
        const loc = base ? `${base}${path}` : path;
        const altLinks = languages.length > 1
            ? languages
                .map((l) => {
                const lp = l === defaultLanguage ? '/' : `/${l}/`;
                const lloc = base ? `${base}${lp}` : lp;
                return `    <xhtml:link rel="alternate" hreflang="${escapeXml(l)}" href="${escapeXml(lloc)}"/>`;
            })
                .join('\n')
            : '';
        urls.push([
            '  <url>',
            `    <loc>${escapeXml(loc)}</loc>`,
            `    <lastmod>${lastmod}</lastmod>`,
            altLinks,
            '  </url>',
        ]
            .filter((l) => l.length > 0)
            .join('\n'));
    }
    const xmlnsAlt = languages.length > 1 ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : '';
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${xmlnsAlt}>`,
        urls.join('\n'),
        '</urlset>',
        '',
    ].join('\n');
}
function escapeXml(s) {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
function buildHtml(config, body, lang = 'en') {
    // Stage 3d — <title> picks up the localised hero/nav title in the target
    // language; `<html lang="...">` reflects the rendered language so
    // assistive tech + the browser's lang-hinting work correctly.
    const { languages, defaultLanguage } = (0, i18n_1.resolveLanguages)(config);
    const hero = config.blocks.find((b) => b.type === 'hero');
    const nav = config.blocks.find((b) => b.type === 'navigation');
    const seo = config.seo || {};
    // v0.0.74 — title resolution: explicit seo.title > hero.title > nav.title > slug.
    const rawTitle = (0, i18n_1.pickLocale)(seo.title, lang, defaultLanguage) ||
        (0, i18n_1.pickLocale)(hero?.title, lang, defaultLanguage) ||
        (0, i18n_1.pickLocale)(nav?.title, lang, defaultLanguage) ||
        config.slug;
    const title = escapeHtml(rawTitle);
    // Description: explicit seo.description > hero.subtitle > generated.
    const heroSubtitle = (0, i18n_1.pickLocale)(hero?.subtitle, lang, defaultLanguage);
    const rawDescription = (0, i18n_1.pickLocale)(seo.description, lang, defaultLanguage) ||
        heroSubtitle ||
        `${rawTitle} — ${config.slug}`;
    const description = escapeHtml(truncateForMeta(rawDescription, 160));
    // v1 configs lack a theme — resolveTheme back-fills DEFAULT_THEME.
    const theme = (0, theme_1.resolveTheme)(config.theme);
    const fontLinks = (0, theme_1.themeFontLinks)(theme);
    // Emit the theme :root block _before_ BASE_CSS so BASE_CSS var() references
    // resolve to theme values. We keep them in separate <style> tags to make
    // the intent obvious when inspecting rendered HTML.
    // v0.0.48 — favicon link. The CLI copies either an operator-uploaded
    // asset named "favicon.<ext>" or the bundled default into <slug>.new/
    // (see resolveFaviconHref in main()). When nothing is wired the link
    // is omitted; nginx returns 404 for /favicon.svg and the browser
    // shows the platform default. That's strictly better than emitting a
    // dead <link> that flashes a broken-icon glyph in some browsers.
    const faviconHref = config.__faviconHref;
    const faviconLink = faviconHref
        ? `<link rel="icon" href="${escapeHtml(faviconHref)}" />`
        : '';
    // v0.0.74 — SEO head block: canonical + hreflang + OG + Twitter + JSON-LD.
    const seoHead = buildSeoHead({
        config,
        seo,
        lang,
        defaultLanguage,
        languages,
        title: rawTitle,
        description: rawDescription,
    });
    return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
  <meta name="description" content="${description}" />
  <meta name="robots" content="${escapeHtml(seo.robots || 'index, follow, max-image-preview:large')}" />
  ${seoHead}
  ${faviconLink}
  <meta name="generator" content="ff-renderer/0.3.0" />
  <meta name="ff-schema-version" content="${config.schema_version}" />
  <meta name="ff-site-version" content="${config.version}" />
  <meta name="ff-theme-preset" content="${escapeHtml(theme.preset ?? '')}" />
  <meta name="ff-lang" content="${escapeHtml(lang)}" />
  <meta name="ff-slug" content="${escapeHtml(config.slug)}" />
  ${fontLinks}
  <style data-ff="theme">${(0, theme_1.themeToCss)(theme)}</style>
  <style data-ff="base">${styles_1.BASE_CSS}</style>
</head>
<body>
  ${body}
  ${visitTrackerScript()}
</body>
</html>
`;
}
/**
 * v0.0.111 — combo visitor analytics. Inline tracker script that fires once
 * per page load, calling POST /_visit (proxied to host-api by nginx). The
 * host returns a visitor_id; we mirror it to localStorage so it survives a
 * cleared cookie. Designed to fail silently — analytics must never block a
 * page load. No third-party endpoint contacted.
 */
function visitTrackerScript() {
    return `<script data-ff="visit-tracker">(function(){
  try {
    var lsKey = '_ff_vid';
    var lsVid = null;
    try { lsVid = localStorage.getItem(lsKey); } catch (e) { /* private mode */ }
    var body = JSON.stringify({
      path: location.pathname || '/',
      referer: document.referrer || null,
      lsVid: lsVid || null,
    });
    fetch('/_visit', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: body,
      keepalive: true,
    }).then(function(r){ return r && r.ok ? r.json() : null; })
      .then(function(j){
        if (j && typeof j.visitor_id === 'string' && /^[a-f0-9]{32}$/.test(j.visitor_id)) {
          try { localStorage.setItem(lsKey, j.visitor_id); } catch (e) { /* private mode */ }
        }
      })
      .catch(function(){ /* analytics never blocks the page */ });
  } catch (e) { /* swallow */ }
})();</script>`;
}
/**
 * v0.0.74 — emit canonical, hreflang, OG, Twitter Card, and JSON-LD WebPage.
 * canonical_url drives canonical + hreflang; absent → derived from the
 * site's first navigation link, falling back to a relative path.
 */
function buildSeoHead(opts) {
    const { config, seo, lang, defaultLanguage, languages, title, description } = opts;
    // Canonical root: explicit seo.canonical_url, else relative.
    // We strip a trailing slash so we can deterministically join lang segments.
    const root = (seo.canonical_url || '').replace(/\/+$/, '');
    // Per-language URL: default lang lives at root/, other langs at root/<lang>/.
    const langPath = (l) => {
        if (!root)
            return l === defaultLanguage ? '/' : `/${l}/`;
        return l === defaultLanguage ? `${root}/` : `${root}/${l}/`;
    };
    const canonical = langPath(lang);
    const ogImage = seo.og_image_ref || '';
    const ogType = seo.og_type || 'website';
    const twitterSite = (seo.twitter_site || '').replace(/^@?/, '@');
    const hreflangLinks = languages.length > 1
        ? languages.map((l) => `<link rel="alternate" hreflang="${escapeHtml(l)}" href="${escapeHtml(langPath(l))}" />`).join('\n  ') +
            `\n  <link rel="alternate" hreflang="x-default" href="${escapeHtml(langPath(defaultLanguage))}" />`
        : '';
    const og = [
        `<meta property="og:type" content="${escapeHtml(ogType)}" />`,
        `<meta property="og:title" content="${escapeHtml(title)}" />`,
        `<meta property="og:description" content="${escapeHtml(description)}" />`,
        `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
        `<meta property="og:locale" content="${escapeHtml(localeFromBcp(lang))}" />`,
        `<meta property="og:site_name" content="${escapeHtml(title)}" />`,
        ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}" />` : '',
    ].filter(Boolean).join('\n  ');
    const twitter = [
        `<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}" />`,
        `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
        `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
        ogImage ? `<meta name="twitter:image" content="${escapeHtml(ogImage)}" />` : '',
        twitterSite && twitterSite !== '@' ? `<meta name="twitter:site" content="${escapeHtml(twitterSite)}" />` : '',
    ].filter(Boolean).join('\n  ');
    const jsonLd = {
        '@context': 'https://schema.org',
        '@type': seo.schema_type || 'WebPage',
        name: title,
        description,
        url: canonical,
        inLanguage: lang,
    };
    if (seo.jsonld_overrides && typeof seo.jsonld_overrides === 'object') {
        Object.assign(jsonLd, seo.jsonld_overrides);
    }
    // Inline JSON in a <script> is safe with </script>-escape; use a defensive
    // replace because JSON.stringify alone won't.
    const jsonLdString = JSON.stringify(jsonLd, null, 2).replace(/<\/script/gi, '<\\/script');
    const out = [
        `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
        hreflangLinks,
        og,
        twitter,
        `<script type="application/ld+json">${jsonLdString}</script>`,
    ].filter(Boolean);
    return out.join('\n  ');
}
/** BCP-47 → OG locale (`en` → `en_US`, `ru` → `ru_RU`). Best-effort. */
function localeFromBcp(lang) {
    if (!lang)
        return 'en_US';
    const lower = lang.toLowerCase();
    if (lower.includes('_'))
        return lang;
    if (lower.includes('-')) {
        const [l, c] = lang.split('-');
        return `${l.toLowerCase()}_${(c || l).toUpperCase()}`;
    }
    const map = {
        en: 'en_US',
        ru: 'ru_RU',
        kk: 'kk_KZ',
        de: 'de_DE',
        fr: 'fr_FR',
        es: 'es_ES',
        zh: 'zh_CN',
        ja: 'ja_JP',
        ko: 'ko_KR',
        ar: 'ar_AE',
        tr: 'tr_TR',
    };
    return map[lower] || `${lower}_${lower.toUpperCase()}`;
}
/** Cap a meta description at the requested length without slicing mid-word. */
function truncateForMeta(s, max) {
    if (!s)
        return '';
    if (s.length <= max)
        return s;
    const cut = s.slice(0, max);
    const lastSpace = cut.lastIndexOf(' ');
    return (lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trimEnd() + '…';
}
function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
async function copyDir(src, dst) {
    await fsp.mkdir(dst, { recursive: true });
    const entries = await fsp.readdir(src, { withFileTypes: true });
    for (const e of entries) {
        const s = path.join(src, e.name);
        const d = path.join(dst, e.name);
        if (e.isDirectory())
            await copyDir(s, d);
        else if (e.isSymbolicLink()) {
            const target = await fsp.readlink(s);
            await fsp.symlink(target, d);
        }
        else {
            await fsp.copyFile(s, d);
        }
    }
}
// Fallback viewer when pdfjs-dist isn't present. Mints a token on load
// (same flow as vms/pdf-viewer/viewer.html) and hands it to the browser's
// built-in PDF engine. Used only on hosts where bootstrap's pdfjs step
// didn't run; in production we ship our custom viewer.html instead.
function stubViewerHtml(slug) {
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
//# sourceMappingURL=cli.js.map