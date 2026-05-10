import type { FastifyInstance } from 'fastify';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { ID_RE, SLUG_RE } from '../config';
import { ensureSiteDirs, siteAssetsDir } from '../lib/store';

// 25 MiB cap for image/asset uploads.
const MAX_ASSET_BYTES = 25 * 1024 * 1024;

interface AssetParams { slug: string; name: string }

// Allowed asset MIME types → extension (images only in Phase 1).
//
// C-2 (2026-04-23): SVG is DELIBERATELY excluded. Served with its own correct
// MIME, browsers still render inline <script> and event handlers inside the
// file, which is stored XSS on every site visitor. `X-Content-Type-Options:
// nosniff` does not mitigate this — nosniff only affects MIME sniffing, not
// SVG's native scripting surface. DOMPurify with the SVG profile is the fix;
// tracked for Phase 2. Until then, reject svg+xml uploads outright.
const ALLOWED_IMAGE: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

// v0.0.127 — favicon-only extension whitelist. ICO is universally safe;
// the renderer's <link rel="icon"> resolver already understands it. SVG
// is INTENTIONALLY still excluded site-wide (stored-XSS surface) — the
// favicon path is no exception, customers who want an SVG favicon must
// upload a PNG/WebP equivalent.
const ALLOWED_FAVICON_IMAGE: Record<string, string> = {
  ...ALLOWED_IMAGE,
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
};

export async function assetsRoutes(app: FastifyInstance) {
  app.put<{ Params: AssetParams }>('/sites/:slug/assets/:name', async (req, reply) => {
    const { slug, name } = req.params;
    if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
    if (!ID_RE.test(name)) { reply.code(400); return { error: 'invalid_name' }; }

    const contentType = (req.headers['content-type'] as string | undefined)?.split(';')[0].trim().toLowerCase();
    // v0.0.127 — favicons get a slightly wider type whitelist (adds ICO).
    const allowed = name === 'favicon' ? ALLOWED_FAVICON_IMAGE : ALLOWED_IMAGE;
    if (!contentType || !(contentType in allowed)) {
      reply.code(400);
      return { error: 'unsupported_media_type', accepted: Object.keys(allowed) };
    }

    const ext = allowed[contentType];
    await ensureSiteDirs(slug);

    // Receive body. Fastify default body parser handles raw streams only with a parser — we
    // register a content-type parser below that reads up to MAX_ASSET_BYTES.
    const buf = req.body as Buffer | undefined;
    if (!Buffer.isBuffer(buf)) { reply.code(400); return { error: 'body_not_buffer' }; }
    if (buf.length === 0) { reply.code(400); return { error: 'empty_body' }; }
    if (buf.length > MAX_ASSET_BYTES) { reply.code(413); return { error: 'too_large' }; }

    const targetDir = siteAssetsDir(slug);
    const finalPath = path.join(targetDir, `${name}${ext}`);
    const tmp = finalPath + '.tmp';

    // Remove any older variant with a different extension for the same logical name.
    try {
      const entries = await fsp.readdir(targetDir);
      for (const e of entries) {
        if (e.startsWith(`${name}.`) && e !== path.basename(finalPath)) {
          await fsp.unlink(path.join(targetDir, e)).catch(() => {/* ignore */});
        }
      }
    } catch {/* ignore */}

    await fsp.writeFile(tmp, buf, { mode: 0o640 });
    await fsp.rename(tmp, finalPath);

    return { ok: true, path: finalPath, size: buf.length };
  });
}
