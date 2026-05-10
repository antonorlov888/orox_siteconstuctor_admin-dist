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
exports.SLOT_RETENTION = exports.AUTO_SLOTS = exports.RETENTION = void 0;
exports.backupsRoot = backupsRoot;
exports.siteBackupsDir = siteBackupsDir;
exports.snapshotPath = snapshotPath;
exports.timestamp = timestamp;
exports.listSnapshots = listSnapshots;
exports.pruneSnapshots = pruneSnapshots;
exports.createSnapshot = createSnapshot;
exports.restoreSnapshot = restoreSnapshot;
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const node_child_process_1 = require("node:child_process");
const config_1 = require("../config");
const store_1 = require("./store");
/**
 * v0.0.76 — Phase 1.4 per-site backup/restore.
 *
 * A snapshot is a gzipped tar of the slug's `/var/sites/<slug>/` tree:
 *   config.json, assets/, documents/.
 *
 * Snapshots live at `/var/sites/_backups/<slug>/<ts>.tar.gz` (the leading
 * underscore on `_backups` keeps it out of `listSites()` because SLUG_RE
 * forbids that prefix). Per-site retention: keep the newest 10, prune the
 * rest.
 *
 * Restore extracts into a sibling `<slug>.restore.<ts>/` then atomic-renames
 * over `<slug>/` (preserving the previous as `<slug>.prev/`). The renderer
 * is invoked separately after a restore — admin's PUT /sites/:slug fires it
 * so we keep the same code path.
 *
 * This module is filesystem-only — bearer + slug guards live at the route.
 */
exports.RETENTION = 10;
exports.AUTO_SLOTS = ['weekly', 'monthly', 'quarterly'];
exports.SLOT_RETENTION = {
    manual: exports.RETENTION,
    weekly: 3,
    monthly: 3,
    quarterly: 3,
};
const BACKUPS_ROOT_NAME = '_backups';
function isSnapshotSlot(s) {
    return s === 'manual' || s === 'weekly' || s === 'monthly' || s === 'quarterly';
}
function backupsRoot() {
    return path.join((0, config_1.loadConfig)().sitesDir, BACKUPS_ROOT_NAME);
}
function siteBackupsDir(slug) {
    if (!config_1.SLUG_RE.test(slug))
        throw new Error(`invalid_slug: ${slug}`);
    return path.join(backupsRoot(), slug);
}
function snapshotPath(slug, ts, slot = 'manual') {
    if (!config_1.SLUG_RE.test(slug))
        throw new Error(`invalid_slug: ${slug}`);
    if (!/^\d{8}T\d{6}Z$/.test(ts))
        throw new Error(`invalid_ts: ${ts}`);
    if (slot === 'manual')
        return path.join(siteBackupsDir(slug), `${ts}.tar.gz`);
    return path.join(siteBackupsDir(slug), `${ts}.${slot}.tar.gz`);
}
function timestamp(now = new Date()) {
    // YYYYMMDDTHHMMSSZ — readable + sortable + safe in filenames.
    const pad = (n) => n.toString().padStart(2, '0');
    return (now.getUTCFullYear().toString() +
        pad(now.getUTCMonth() + 1) +
        pad(now.getUTCDate()) +
        'T' +
        pad(now.getUTCHours()) +
        pad(now.getUTCMinutes()) +
        pad(now.getUTCSeconds()) +
        'Z');
}
async function listSnapshots(slug) {
    const dir = siteBackupsDir(slug);
    let entries;
    try {
        entries = await fsp.readdir(dir);
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return [];
        throw e;
    }
    const out = [];
    for (const name of entries) {
        // v0.0.116 — accept both `<ts>.tar.gz` (manual, pre-fix) and
        // `<ts>.<slot>.tar.gz` (auto). The slot decides which retention
        // bucket the snapshot lives in.
        let ts = '';
        let slot = 'manual';
        let m = /^(\d{8}T\d{6}Z)\.tar\.gz$/.exec(name);
        if (m) {
            ts = m[1];
        }
        else {
            const m2 = /^(\d{8}T\d{6}Z)\.([a-z]+)\.tar\.gz$/.exec(name);
            if (!m2)
                continue;
            const slotRaw = m2[2];
            if (!isSnapshotSlot(slotRaw))
                continue;
            ts = m2[1];
            slot = slotRaw;
        }
        const full = path.join(dir, name);
        let size = 0;
        let createdMs = 0;
        try {
            const st = await fsp.stat(full);
            size = st.size;
            createdMs = st.mtimeMs;
        }
        catch { /* skip — race */ }
        out.push({ ts, size, created_at: new Date(createdMs).toISOString(), path: full, slot });
    }
    out.sort((a, b) => (a.ts > b.ts ? -1 : a.ts < b.ts ? 1 : 0));
    return out;
}
/**
 * Prune within a single slot. Pass {slot: 'manual'} (default) for the
 * legacy behaviour. Auto-snapshot calls pass the matching slot so each
 * (weekly/monthly/quarterly) bucket prunes independently — keeping 3
 * weekly + 3 monthly + 3 quarterly archives at most.
 */
async function pruneSnapshots(slug, opts = {}) {
    const slot = opts.slot ?? 'manual';
    const retention = opts.retention ?? exports.SLOT_RETENTION[slot];
    const list = (await listSnapshots(slug)).filter((s) => s.slot === slot);
    const drop = list.slice(retention);
    for (const e of drop) {
        await fsp.rm(e.path, { force: true }).catch(() => undefined);
    }
    return { pruned: drop.map((e) => e.ts) };
}
/**
 * Create a tar.gz of `/var/sites/<slug>/` containing config.json + assets/
 * + documents/. Does NOT include `/var/www/<slug>/` — those are renderer
 * artifacts and are reproducible from config.json by re-running the renderer.
 *
 * Returns the snapshot's ts and final size on disk.
 */
async function createSnapshot(slug, opts = {}) {
    if (!config_1.SLUG_RE.test(slug))
        throw new Error(`invalid_slug: ${slug}`);
    // Make sure the slug actually exists. Snapshot of a missing dir is a 404.
    if (!fs.existsSync((0, store_1.siteRoot)(slug))) {
        const err = new Error('site_not_found');
        err.code = 'SITE_NOT_FOUND';
        throw err;
    }
    const slot = opts.slot ?? 'manual';
    const ts = timestamp();
    await fsp.mkdir(siteBackupsDir(slug), { recursive: true });
    const out = snapshotPath(slug, ts, slot);
    // --force-local: GNU tar treats a `:` in a path as host:remote (rsh-style).
    // The production sitesDir is /var/sites (no colon), so this is a no-op on
    // Linux. On Windows test runs `C:\...` would otherwise be parsed as remote.
    await runTar([
        '--force-local',
        '-C', (0, config_1.loadConfig)().sitesDir,
        '-czf', out,
        '--owner=0', '--group=0',
        slug,
    ]);
    let size = 0;
    try {
        const st = await fsp.stat(out);
        size = st.size;
    }
    catch { /* ignore */ }
    const { pruned } = await pruneSnapshots(slug, { slot });
    return {
        ts,
        size,
        created_at: new Date().toISOString(),
        path: out,
        slot,
        pruned,
    };
}
async function restoreSnapshot(slug, ts) {
    if (!config_1.SLUG_RE.test(slug))
        throw new Error(`invalid_slug: ${slug}`);
    if (!/^\d{8}T\d{6}Z$/.test(ts))
        throw new Error(`invalid_ts: ${ts}`);
    // v0.0.116 — restore by ts only (caller doesn't need to know the slot).
    // Look across every slot for an archive with the matching timestamp.
    const list = await listSnapshots(slug);
    const found = list.find((s) => s.ts === ts);
    if (!found) {
        const err = new Error('snapshot_not_found');
        err.code = 'SNAPSHOT_NOT_FOUND';
        throw err;
    }
    const archive = found.path;
    if (!fs.existsSync(archive)) {
        const err = new Error('snapshot_not_found');
        err.code = 'SNAPSHOT_NOT_FOUND';
        throw err;
    }
    const cfg = (0, config_1.loadConfig)();
    const stagingDir = path.join(cfg.sitesDir, `${slug}.restore.${Date.now()}`);
    await fsp.mkdir(stagingDir, { recursive: true });
    // Extract into stagingDir/<slug>/. --force-local handles Windows test paths.
    await runTar(['--force-local', '-C', stagingDir, '-xzf', archive]);
    const stagedSiteRoot = path.join(stagingDir, slug);
    if (!fs.existsSync(stagedSiteRoot)) {
        await fsp.rm(stagingDir, { recursive: true, force: true });
        throw new Error('snapshot_layout_invalid');
    }
    // Atomic-ish swap: move existing <slug> → <slug>.prev (if it exists),
    // then rename staged → <slug>.
    const live = (0, store_1.siteRoot)(slug);
    const prev = live + '.prev';
    let preservedPrev = null;
    if (fs.existsSync(live)) {
        // Best-effort wipe of any older .prev so the rename below succeeds on
        // every filesystem. If wipe fails the rename will surface the error.
        if (fs.existsSync(prev)) {
            await fsp.rm(prev, { recursive: true, force: true });
        }
        await fsp.rename(live, prev);
        preservedPrev = prev;
    }
    await fsp.rename(stagedSiteRoot, live);
    // Clean up the now-empty staging dir.
    await fsp.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    // Make sure the assets+documents subdirs exist (a snapshot taken before
    // these were created might lack them).
    await (0, store_1.ensureSiteDirs)(slug);
    return { slug, ts, promoted_from: archive, preserved_prev: preservedPrev };
}
function runTar(args) {
    // GNU tar on Git-Bash treats backslashes inconsistently. Convert any
    // Windows-style path argument to forward slashes; on Linux this is a no-op.
    const normalized = process.platform === 'win32'
        ? args.map((a) => (a.includes('\\') ? a.replace(/\\/g, '/') : a))
        : args;
    return new Promise((resolve, reject) => {
        const c = (0, node_child_process_1.spawn)('tar', normalized, { stdio: ['ignore', 'ignore', 'pipe'] });
        const errChunks = [];
        c.stderr.on('data', (d) => errChunks.push(Buffer.from(d)));
        c.once('error', reject);
        c.once('close', (code) => {
            if (code === 0)
                return resolve();
            reject(new Error(`tar exit ${code}: ${Buffer.concat(errChunks).toString('utf8').slice(0, 500)}`));
        });
    });
}
//# sourceMappingURL=snapshot.js.map