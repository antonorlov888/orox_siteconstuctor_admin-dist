import * as path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { SLUG_RE } from '../config';
import {
  createSnapshot, listSnapshots, restoreSnapshot, RETENTION,
  siteBackupsDir, snapshotPath,
} from '../lib/snapshot';
import { renderSite } from '../lib/render';

interface SiteParams { slug: string }

/**
 * v0.0.76 — Phase 1.4 per-site snapshot lifecycle.
 *
 *   GET    /sites/:slug/snapshots               -> { snapshots: [...] }
 *   POST   /sites/:slug/snapshots               -> { ok, ts, size, pruned }
 *   POST   /sites/:slug/snapshots/:ts/restore   -> { ok, restore_report, render }
 *
 * Snapshots are stored under /var/sites/_backups/<slug>/<ts>.tar.gz. The
 * leading underscore prefix on `_backups` keeps it out of listSites()
 * because SLUG_RE forbids that prefix (defense-in-depth).
 */
export async function snapshotsRoutes(app: FastifyInstance) {
  app.get<{ Params: SiteParams }>('/sites/:slug/snapshots', async (req, reply) => {
    const { slug } = req.params;
    if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
    const snapshots = await listSnapshots(slug);
    return { snapshots, retention: RETENTION };
  });

  app.post<{ Params: SiteParams }>('/sites/:slug/snapshots', async (req, reply) => {
    const { slug } = req.params;
    if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
    try {
      const r = await createSnapshot(slug);
      return {
        ok: true,
        ts: r.ts,
        size: r.size,
        created_at: r.created_at,
        pruned: r.pruned,
        retention: RETENTION,
      };
    } catch (err) {
      const code = (err as Error & { code?: string }).code;
      if (code === 'SITE_NOT_FOUND') {
        reply.code(404);
        return { error: 'site_not_found' };
      }
      reply.code(500);
      return { error: 'snapshot_failed', detail: (err as Error).message };
    }
  });

  app.post<{ Params: SiteParams & { ts: string } }>(
    '/sites/:slug/snapshots/:ts/restore',
    async (req, reply) => {
      const { slug, ts } = req.params;
      if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
      // Path-confinement check: even though `ts` is regex-validated inside
      // snapshotPath(), assert the resolved archive path is still under
      // /var/sites/_backups/<slug>/. Defense-in-depth against future regex
      // weakening or symlink shenanigans.
      try {
        const archive = snapshotPath(slug, ts);
        const root = path.resolve(siteBackupsDir(slug)) + path.sep;
        if (!path.resolve(archive).startsWith(root)) {
          reply.code(400);
          return { error: 'invalid_snapshot_path' };
        }
      } catch {
        reply.code(400);
        return { error: 'invalid_snapshot_path' };
      }
      try {
        const report = await restoreSnapshot(slug, ts);
        // Re-render so /var/www/<slug>/ matches the restored config.
        const render = await renderSite(slug);
        return {
          ok: true,
          restore: report,
          render: render.ok
            ? { ok: true }
            : { ok: false, code: render.code, stderr: render.stderr.slice(-2000) },
        };
      } catch (err) {
        const code = (err as Error & { code?: string }).code;
        if (code === 'SNAPSHOT_NOT_FOUND') {
          reply.code(404);
          return { error: 'snapshot_not_found' };
        }
        reply.code(500);
        return { error: 'restore_failed', detail: (err as Error).message };
      }
    },
  );
}
