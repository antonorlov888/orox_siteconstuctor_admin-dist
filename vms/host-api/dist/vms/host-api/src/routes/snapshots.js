"use strict";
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
exports.snapshotsRoutes = snapshotsRoutes;
const path = __importStar(require("node:path"));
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
        // Path-confinement check: even though `ts` is regex-validated inside
        // snapshotPath(), assert the resolved archive path is still under
        // /var/sites/_backups/<slug>/. Defense-in-depth against future regex
        // weakening or symlink shenanigans.
        try {
            const archive = (0, snapshot_1.snapshotPath)(slug, ts);
            const root = path.resolve((0, snapshot_1.siteBackupsDir)(slug)) + path.sep;
            if (!path.resolve(archive).startsWith(root)) {
                reply.code(400);
                return { error: 'invalid_snapshot_path' };
            }
        }
        catch {
            reply.code(400);
            return { error: 'invalid_snapshot_path' };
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