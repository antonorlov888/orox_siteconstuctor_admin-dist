"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.snapshotsRoutes = snapshotsRoutes;
const config_1 = require("../config");
const snapshot_1 = require("../lib/snapshot");
const render_1 = require("../lib/render");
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
async function snapshotsRoutes(app) {
    app.get('/sites/:slug/snapshots', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const snapshots = await (0, snapshot_1.listSnapshots)(slug);
        return { snapshots, retention: snapshot_1.RETENTION };
    });
    app.post('/sites/:slug/snapshots', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        try {
            const r = await (0, snapshot_1.createSnapshot)(slug);
            return {
                ok: true,
                ts: r.ts,
                size: r.size,
                created_at: r.created_at,
                pruned: r.pruned,
                retention: snapshot_1.RETENTION,
            };
        }
        catch (err) {
            const code = err.code;
            if (code === 'SITE_NOT_FOUND') {
                reply.code(404);
                return { error: 'site_not_found' };
            }
            reply.code(500);
            return { error: 'snapshot_failed', detail: err.message };
        }
    });
    app.post('/sites/:slug/snapshots/:ts/restore', async (req, reply) => {
        const { slug, ts } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        try {
            const report = await (0, snapshot_1.restoreSnapshot)(slug, ts);
            // Re-render so /var/www/<slug>/ matches the restored config.
            const render = await (0, render_1.renderSite)(slug);
            return {
                ok: true,
                restore: report,
                render: render.ok
                    ? { ok: true }
                    : { ok: false, code: render.code, stderr: render.stderr.slice(-2000) },
            };
        }
        catch (err) {
            const code = err.code;
            if (code === 'SNAPSHOT_NOT_FOUND') {
                reply.code(404);
                return { error: 'snapshot_not_found' };
            }
            reply.code(500);
            return { error: 'restore_failed', detail: err.message };
        }
    });
}
//# sourceMappingURL=snapshots.js.map