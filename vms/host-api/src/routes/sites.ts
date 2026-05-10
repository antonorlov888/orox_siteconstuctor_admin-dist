import * as path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { SUPPORTED_SCHEMA_VERSIONS, type SiteConfig } from '../types/blocks';
import { SLUG_RE } from '../config';
import {
  deleteSite, ensureSiteDirs, listSites, readSiteConfig, siteDocumentsDir, siteRoot, writeSiteConfigAtomic,
} from '../lib/store';
import { renderSite } from '../lib/render';

interface SiteParams { slug: string }

function validateConfigShape(cfg: unknown): string | null {
  if (!cfg || typeof cfg !== 'object') return 'not_object';
  const c = cfg as Partial<SiteConfig>;
  if (typeof c.slug !== 'string' || !SLUG_RE.test(c.slug)) return 'invalid_slug';
  if (typeof c.schema_version !== 'number') return 'missing_schema_version';
  if (!(SUPPORTED_SCHEMA_VERSIONS as readonly number[]).includes(c.schema_version)) {
    return `unsupported_schema_version:${c.schema_version}`;
  }
  if (!Array.isArray(c.blocks)) return 'blocks_not_array';

  // Pre-resolve docs root for the path-confinement check below.
  const docsDirResolved = path.resolve(siteDocumentsDir(c.slug));

  // Light per-block shape check — renderer will reject anything else at render time.
  for (const b of c.blocks) {
    if (!b || typeof b !== 'object') return 'block_not_object';
    if (typeof (b as any).type !== 'string') return 'block_missing_type';
    if (typeof (b as any).id !== 'string') return 'block_missing_id';
    if (typeof (b as any).order !== 'number') return 'block_missing_order';
    // v0.0.107 — file_ref must resolve UNDER the site's documents/ tree.
    // v0.0.103 over-rejected by banning all absolute paths, which broke the
    // legitimate asset-upload flow that returns paths like
    // /var/sites/<slug>/documents/<file>.pdf. Restore that flow but keep the
    // confinement check: absolute paths outside docsDir, or relative paths
    // that traverse out via "..", are still rejected — same semantics as the
    // runtime resolver in routes/documents.ts.
    if ((b as any).type === 'documents' && Array.isArray((b as any).rows)) {
      for (const r of (b as any).rows as Array<{ file_ref?: unknown }>) {
        const ref = r?.file_ref;
        if (typeof ref !== 'string' || ref === '') continue; // empty rows are allowed
        const abs = path.isAbsolute(ref) ? ref : path.join(docsDirResolved, ref);
        const resolved = path.resolve(abs);
        if (resolved !== docsDirResolved && !resolved.startsWith(docsDirResolved + path.sep)) {
          return 'invalid_file_ref_outside_docs_dir';
        }
      }
    }
  }
  return null;
}

export async function sitesRoutes(app: FastifyInstance) {
  app.get('/sites', async () => {
    // Return rich objects so admin can list sites with version + last update
    // without N round-trips. Admin's hostClient.listSites expects
    // HostSiteSummary[] with {slug, version, updated_at}.
    const slugs = await listSites();
    const sites = await Promise.all(
      slugs.map(async (slug) => {
        const cfg = await readSiteConfig(slug);
        return {
          slug,
          version: cfg?.version ?? null,
          updated_at: cfg?.updated_at ?? null,
        };
      })
    );
    return { sites };
  });

  app.get<{ Params: SiteParams }>('/sites/:slug', async (req, reply) => {
    const { slug } = req.params;
    if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
    const config = await readSiteConfig(slug);
    if (!config) { reply.code(404); return { error: 'not_found' }; }
    return config;
  });

  app.put<{ Params: SiteParams; Body: unknown }>('/sites/:slug', async (req, reply) => {
    const { slug } = req.params;
    if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }

    const err = validateConfigShape(req.body);
    if (err) { reply.code(400); return { error: err }; }
    const incoming = req.body as SiteConfig;
    if (incoming.slug !== slug) { reply.code(400); return { error: 'slug_mismatch' }; }

    const existing = await readSiteConfig(slug);
    const now = new Date().toISOString();
    const toWrite: SiteConfig = {
      ...incoming,
      created_at: existing?.created_at ?? incoming.created_at ?? now,
      updated_at: now,
      version: (existing?.version ?? 0) + 1,
    };

    await ensureSiteDirs(slug);
    await writeSiteConfigAtomic(slug, toWrite);

    // Render synchronously; admin only sees 200 on exit 0.
    const render = await renderSite(slug);
    if (!render.ok) {
      reply.code(500);
      return { error: 'render_failed', code: render.code, stderr: render.stderr.slice(-2000) };
    }
    return { ok: true, version: toWrite.version, root: siteRoot(slug) };
  });

  app.delete<{ Params: SiteParams }>('/sites/:slug', async (req, reply) => {
    const { slug } = req.params;
    if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
    // v0.0.74 — return what was freed so admin can audit the purge.
    const report = await deleteSite(slug);
    return { ok: true, ...report };
  });
}
