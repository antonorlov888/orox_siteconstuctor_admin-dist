"use strict";
// v0.0.84 — site dashboard stats. Read-only aggregation over the
// existing HMAC-chained audit log.
//
// Exposed metrics:
//   * unique_actors_today / 7d / 30d  — distinct masked IPs hitting any
//     route belonging to the site (audit lines whose `slug === <slug>`).
//   * top_routes — top-5 (route, count) pairs in the last 30 days.
//   * status_buckets — count per HTTP status class (2xx / 3xx / 4xx / 5xx).
//   * last_deploy_ts — most recent `PUT /sites/:slug` 2xx audit line.
//
// Streamed read; the audit file is the same one activity.ts already
// scans, but we use a different reduce shape so we keep the two
// aggregators independent.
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
exports.aggregateDashboard = aggregateDashboard;
const fs = __importStar(require("node:fs"));
const config_1 = require("../config");
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
async function aggregateDashboard(slug) {
    if (!SLUG_RE.test(slug))
        throw new Error('invalid_slug');
    const cfg = (0, config_1.loadConfig)();
    const file = cfg.auditFile;
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const cutoff30 = now - 30 * dayMs;
    const cutoff7 = now - 7 * dayMs;
    const cutoff1 = now - 1 * dayMs;
    const today = new Set();
    const week = new Set();
    const month = new Set();
    const routeCounts = new Map();
    const statusBuckets = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
    let lastDeploy;
    let events = 0;
    if (!fs.existsSync(file)) {
        return {
            slug,
            unique_actors_today: 0,
            unique_actors_7d: 0,
            unique_actors_30d: 0,
            top_routes: [],
            status_buckets: statusBuckets,
            events_scanned: 0,
        };
    }
    const stream = fs.createReadStream(file, { encoding: 'utf8' });
    let buf = '';
    await new Promise((resolve, reject) => {
        stream.on('data', (chunk) => {
            buf += chunk;
            let idx = buf.indexOf('\n');
            while (idx >= 0) {
                const line = buf.slice(0, idx);
                buf = buf.slice(idx + 1);
                idx = buf.indexOf('\n');
                if (line)
                    processLine(line);
            }
        });
        stream.on('end', () => {
            if (buf.trim())
                processLine(buf);
            resolve();
        });
        stream.on('error', reject);
    });
    function processLine(line) {
        let parsed;
        try {
            parsed = JSON.parse(line);
        }
        catch {
            return;
        }
        if (parsed.slug !== slug)
            return;
        events++;
        const tsMs = Date.parse(parsed.ts || '');
        if (Number.isNaN(tsMs))
            return;
        if (tsMs < cutoff30)
            return;
        const ip = parsed.actor_ip || 'unknown';
        if (tsMs >= cutoff1)
            today.add(ip);
        if (tsMs >= cutoff7)
            week.add(ip);
        month.add(ip);
        const route = parsed.route || 'unknown';
        routeCounts.set(route, (routeCounts.get(route) ?? 0) + 1);
        const status = typeof parsed.status === 'number' ? parsed.status : 0;
        if (status >= 200 && status < 300)
            statusBuckets['2xx']++;
        else if (status >= 300 && status < 400)
            statusBuckets['3xx']++;
        else if (status >= 400 && status < 500)
            statusBuckets['4xx']++;
        else if (status >= 500)
            statusBuckets['5xx']++;
        // Last deploy: the canonical successful PUT to /sites/:slug.
        if (route === 'PUT /sites/:slug' &&
            status >= 200 && status < 300 &&
            (!lastDeploy || (parsed.ts && parsed.ts > lastDeploy))) {
            lastDeploy = parsed.ts;
        }
    }
    const topRoutes = Array.from(routeCounts.entries())
        .map(([route, count]) => ({ route, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);
    return {
        slug,
        unique_actors_today: today.size,
        unique_actors_7d: week.size,
        unique_actors_30d: month.size,
        top_routes: topRoutes,
        status_buckets: statusBuckets,
        last_deploy_ts: lastDeploy,
        events_scanned: events,
    };
}
//# sourceMappingURL=dashboard.js.map