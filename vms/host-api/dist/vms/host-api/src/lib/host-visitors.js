"use strict";
/**
 * v0.0.127 — host-wide visitor analytics aggregation.
 *
 * The per-site reader at lib/visits.readRecentVisits scans the entire
 * /var/log/ff-host-visits.jsonl for every call. For a host detail
 * dashboard we want a SINGLE pass that produces:
 *
 *   - 24h + 7d unique-visitor counts (across every site on this host)
 *   - per-site rollup (slug → uniques today, page views today)
 *   - top paths viewed in the last 24h
 *   - top documents viewed in the last 24h (via the host audit log,
 *     where /pdf-stream events are recorded)
 *   - newest N visit lines for a recent-activity table
 *
 * Privacy: same as visits.ts — IP/UA never persisted, only the HMAC
 * `ip_ua_hash` (already on each line). We surface the masked
 * representation `<short-prefix>...` to the operator.
 *
 * Cost: a single pass over the visits log + a single pass over the
 * audit log. We bound the audit-log read at MAX_AUDIT_BYTES so a
 * long-running host with megabytes of audit lines doesn't OOM.
 */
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
exports.buildVisitorSummary = buildVisitorSummary;
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const readline = __importStar(require("node:readline"));
const config_1 = require("../config");
const MAX_AUDIT_BYTES = 4 * 1024 * 1024;
function isoMinusHours(h) {
    return new Date(Date.now() - h * 60 * 60 * 1000).toISOString();
}
function visitorKey(v) {
    return v.visitor_id || v.ip_ua_hash || `${v.slug}:${v.path}`;
}
function shortenVisitor(v) {
    const id = v.visitor_id || '';
    if (id)
        return `vid ${id.slice(0, 8)}…`;
    const h = v.ip_ua_hash || '';
    if (h)
        return `hash ${h.slice(0, 8)}…`;
    return 'anonymous';
}
async function buildVisitorSummary() {
    const cfg = (0, config_1.loadConfig)();
    const cutoff24 = isoMinusHours(24);
    const cutoff7d = isoMinusHours(24 * 7);
    const visits24Bag = new Set();
    const visits7dBag = new Set();
    let visits24 = 0;
    let visits7d = 0;
    // Per-slug sets: keep visitors-per-slug separately so we don't
    // double-count a single visitor that hit two sites.
    const perSlug = new Map();
    const pathCounts = new Map();
    const recentLines = [];
    const RECENT_BUF = 50;
    // Single pass over the visits log.
    let stream;
    try {
        stream = fs.createReadStream(cfg.visitsFile, { encoding: 'utf8' });
    }
    catch {
        return emptySummary();
    }
    try {
        const rl = readline.createInterface({ input: stream });
        for await (const raw of rl) {
            if (!raw)
                continue;
            let line;
            try {
                line = JSON.parse(raw);
            }
            catch {
                continue;
            }
            if (!line.ts || !line.slug)
                continue;
            const within24 = line.ts >= cutoff24;
            const within7d = line.ts >= cutoff7d;
            if (!within7d)
                continue;
            const k = visitorKey(line);
            if (within24) {
                visits24++;
                visits24Bag.add(k);
                const p = line.path || '/';
                const pk = `${line.slug}|${p}`;
                const cur = pathCounts.get(pk);
                if (cur)
                    cur.count++;
                else
                    pathCounts.set(pk, { slug: line.slug, count: 1 });
            }
            visits7d++;
            visits7dBag.add(k);
            let bucket = perSlug.get(line.slug);
            if (!bucket) {
                bucket = { visits24: 0, uniques24: new Set(), visits7d: 0 };
                perSlug.set(line.slug, bucket);
            }
            if (within24) {
                bucket.visits24++;
                bucket.uniques24.add(k);
            }
            bucket.visits7d++;
            // Newest-first via simple insert + truncate. Stream is forward-only
            // so we keep the last N lines we saw.
            recentLines.push(line);
            if (recentLines.length > RECENT_BUF * 4) {
                recentLines.splice(0, recentLines.length - RECENT_BUF * 2);
            }
        }
    }
    catch {
        /* swallow — partial result is fine */
    }
    recentLines.sort((a, b) => ((a.ts || '') < (b.ts || '') ? 1 : -1));
    const top_paths_24h = Array.from(pathCounts.entries())
        .map(([k, v]) => {
        const path = k.slice(v.slug.length + 1);
        return { path, slug: v.slug, visits: v.count };
    })
        .sort((a, b) => b.visits - a.visits)
        .slice(0, 10);
    const per_site = Array.from(perSlug.entries())
        .map(([slug, b]) => ({
        slug,
        visits_24h: b.visits24,
        uniques_24h: b.uniques24.size,
        visits_7d: b.visits7d,
    }))
        .sort((a, b) => b.visits_24h - a.visits_24h);
    // Audit log → top documents 24h. Lines are JSONL with shape
    // {ts, route, slug, document_id?, actor_ip?, status} from
    // vms/host-api/src/lib/audit.ts. /pdf-stream is a doc-stream event;
    // /sites/:slug/documents/:id/mint-token is a session start.
    const auditPath = cfg.auditFile ?? '/var/log/ff-host-audit.jsonl';
    const docs = new Map();
    try {
        await fsp.access(auditPath, fs.constants.R_OK);
        const stat = await fsp.stat(auditPath);
        const start = Math.max(0, stat.size - MAX_AUDIT_BYTES);
        const fh = await fsp.open(auditPath, 'r');
        try {
            const slice = Buffer.alloc(stat.size - start);
            await fh.read(slice, 0, slice.length, start);
            const lines = slice.toString('utf8').split('\n');
            for (const raw of lines) {
                if (!raw)
                    continue;
                let entry;
                try {
                    entry = JSON.parse(raw);
                }
                catch {
                    continue;
                }
                if (!entry.ts || entry.ts < cutoff24)
                    continue;
                if (!entry.slug || !entry.document_id)
                    continue;
                const key = `${entry.slug}|${entry.document_id}`;
                let bucket = docs.get(key);
                if (!bucket) {
                    bucket = { sessions: 0, streams: 0 };
                    docs.set(key, bucket);
                }
                if (typeof entry.route === 'string') {
                    if (entry.route.includes('mint-token'))
                        bucket.sessions++;
                    else if (entry.route.includes('pdf-stream'))
                        bucket.streams++;
                }
            }
        }
        finally {
            await fh.close();
        }
    }
    catch {
        /* no audit log readable yet */
    }
    const top_documents_24h = Array.from(docs.entries())
        .map(([k, v]) => {
        const sep = k.indexOf('|');
        return {
            slug: k.slice(0, sep),
            document_id: k.slice(sep + 1),
            sessions: v.sessions,
            streams: v.streams,
        };
    })
        .sort((a, b) => (b.streams + b.sessions) - (a.streams + a.sessions))
        .slice(0, 10);
    return {
        generated_at: new Date().toISOString(),
        totals: {
            visits_24h: visits24,
            uniques_24h: visits24Bag.size,
            visits_7d: visits7d,
            uniques_7d: visits7dBag.size,
        },
        per_site,
        top_paths_24h,
        top_documents_24h,
        recent_visits: recentLines.slice(0, RECENT_BUF).map((l) => ({
            ts: l.ts || '',
            slug: l.slug || '',
            path: l.path || '/',
            visitor_short: shortenVisitor(l),
            referer: l.referer ?? null,
        })),
    };
}
function emptySummary() {
    return {
        generated_at: new Date().toISOString(),
        totals: { visits_24h: 0, uniques_24h: 0, visits_7d: 0, uniques_7d: 0 },
        per_site: [],
        top_paths_24h: [],
        top_documents_24h: [],
        recent_visits: [],
    };
}
//# sourceMappingURL=host-visitors.js.map