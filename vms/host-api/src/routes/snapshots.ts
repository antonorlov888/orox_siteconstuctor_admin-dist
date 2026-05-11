import type { FastifyInstance } from 'fastify';
import { SLUG_RE } from '../config';
import {
  createSnapshot, listSnapshots, restoreSnapshot, RETENTION,
  AUTO_SLOTS, SLOT_RETENTION,
  type SnapshotSlot,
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
    // v0.0.116 — also surface the per-slot retention so the admin UI
    // can render the auto-snapshot slots without hardcoding the limits.
    return { snapshots, retention: RETENTION, slot_retention: SLOT_RETENTION };
  });

  // v0.0.116 — auto-snapshot trigger. Body / query carries which slot to
  // write into. Same contract as the manual POST below, but the file
  // lands at /var/sites/_backups/<slug>/<ts>.<slot>.tar.gz and prunes
  // within that slot's bucket (3 weekly + 3 monthly + 3 quarterly).
  app.post<{ Params: SiteParams; Querystring: { slot?: string } }>(
    '/sites/:slug/snapshots/auto',
    async (req, reply) => {
      const { slug } = req.params;
      if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
      const slotRaw = (req.query?.slot ?? '').toString();
      if (!(AUTO_SLOTS as ReadonlyArray<string>).includes(slotRaw)) {
        reply.code(400);
        return { error: 'invalid_slot', allowed: AUTO_SLOTS };
      }
      const slot = slotRaw as Exclude<SnapshotSlot, 'manual'>;
      try {
        const r = await createSnapshot(slug, { slot });
        return {
          ok: true,
          ts: r.ts,
          slot,
          size: r.size,
          created_at: r.created_at,
          pruned: r.pruned,
          retention: SLOT_RETENTION[slot],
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
    },
  );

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
      // v0.0.116 — restore now resolves the archive via listSnapshots
      // (so it finds slot-suffixed auto archives). The lib enforces ts
      // shape and confines paths under siteBackupsDir; the explicit
      // path-confinement check we used to do here is redundant. Keep
      // an early ts-shape gate for fail-fast UX.
      if (!/^\d{8}T\d{6}Z$/.test(ts)) {
        reply.code(400);
        return { error: 'invalid_ts' };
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
