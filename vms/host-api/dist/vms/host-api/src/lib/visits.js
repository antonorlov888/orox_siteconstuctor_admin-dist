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
exports.ipUaHash = ipUaHash;
exports.newVisitorId = newVisitorId;
exports.isValidVisitorId = isValidVisitorId;
exports.appendVisit = appendVisit;
exports.readRecentVisits = readRecentVisits;
/**
 * v0.0.111 — combo visitor analytics for customer sites. No third-party
 * tracker; the data never leaves the host VM.
 *
 * Three signals stitched at write time:
 *
 *   1. visitor_id: 16-byte hex minted server-side, mirrored to the
 *      browser via two channels — an HttpOnly=false cookie
 *      (`ff_vid_<slug>`) AND localStorage `_ff_vid` (the renderer's
 *      injected script copies the cookie into LS on first response).
 *      Cookie + LS together make the id resilient to either side
 *      being cleared.
 *
 *   2. ip_ua_hash: HMAC(audit_secret, `${ip}|${ua}`) — server-side
 *      fallback identity if both cookie and LS are gone (e.g.
 *      privacy-mode browser). Stable across visits from the same
 *      device + network. Audit secret is reused so we don't add a
 *      new file under /etc/ff-host.
 *
 *   3. log line: append-only JSONL at /var/log/ff-host-visits.jsonl
 *      with {ts, slug, visitor_id, ip_ua_hash, path, referer, ua}.
 *      No bytes-of-page or event-data — that would be heavier and
 *      requires a separate compliance review.
 *
 * Privacy: no PII fields. ip_ua_hash is derived (one-way). The full
 * IP and User-Agent string are NOT persisted — only the hash.
 *
 * Operator surface: the admin reads this jsonl over the SSH tunnel
 * via GET /sites/:slug/_visits (bearer-protected) and renders a
 * simple table.
 */
const crypto = __importStar(require("node:crypto"));
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const readline = __importStar(require("node:readline"));
const config_1 = require("../config");
let cachedSecret = null;
function loadAuditSecret() {
    if (cachedSecret !== null)
        return cachedSecret;
    // Re-derive from audit chain's secret file (already provisioned by bootstrap
    // at /etc/ff-host/audit_secret, mode 0400, ff-host owned). On a host where
    // audit isn't ready yet (extremely early boot) we fall back to an env var.
    const envVar = process.env.FF_AUDIT_SECRET ?? '';
    if (envVar) {
        cachedSecret = envVar;
        return cachedSecret;
    }
    const file = process.env.FF_AUDIT_SECRET_FILE ?? '/etc/ff-host/audit_secret';
    try {
        cachedSecret = fs.readFileSync(file, 'utf8').trim();
    }
    catch {
        // No secret available — return empty; the caller falls back to
        // identifying visits only by visitor_id.
        cachedSecret = '';
    }
    return cachedSecret;
}
function ipUaHash(ip, ua) {
    const secret = loadAuditSecret();
    if (!secret)
        return '';
    const cleanedIp = (ip ?? '').replace(/^::ffff:/i, '');
    const input = `${cleanedIp}|${ua ?? ''}`;
    return crypto.createHmac('sha256', secret).update(input).digest('hex').slice(0, 32);
}
function newVisitorId() {
    return crypto.randomBytes(16).toString('hex');
}
const VID_RE = /^[a-f0-9]{32}$/;
function isValidVisitorId(s) {
    return typeof s === 'string' && VID_RE.test(s);
}
async function appendVisit(line) {
    const cfg = (0, config_1.loadConfig)();
    const target = cfg.visitsFile;
    // Best-effort directory create. fs.appendFile creates the file if missing
    // but won't create the parent dir.
    await fsp.mkdir(path.dirname(target), { recursive: true }).catch(() => undefined);
    // Append-only. We deliberately do NOT chain-hash these lines (audit log
    // does that for compliance-relevant events; visits are operator stats and
    // the failure mode of a missed line is "stat slightly off", not "audit
    // gap"). Fast path beats compliance pomp here.
    const json = JSON.stringify(line) + '\n';
    await fsp.appendFile(target, json, { mode: 0o640 });
}
async function readRecentVisits(opts) {
    const cfg = (0, config_1.loadConfig)();
    const limit = Math.max(1, Math.min(opts.limit ?? 200, 5_000));
    // Naive tail: read the whole file line-by-line, keep last N matches.
    // The visits log will rotate (logrotate; not implemented in this commit
    // — acceptable for v0.0.111 as the file grows ~100 bytes per visit and
    // the operator will logrotate the host eventually).
    const out = [];
    let stream = null;
    try {
        stream = fs.createReadStream(cfg.visitsFile, { encoding: 'utf8' });
    }
    catch {
        return [];
    }
    const rl = readline.createInterface({ input: stream });
    for await (const raw of rl) {
        if (!raw)
            continue;
        let parsed;
        try {
            parsed = JSON.parse(raw);
        }
        catch {
            continue;
        }
        if (parsed.slug !== opts.slug)
            continue;
        if (opts.beforeTs && parsed.ts >= opts.beforeTs)
            continue;
        out.push(parsed);
        if (out.length > limit * 4) {
            // Soft trim — we're storing more than needed during the scan so the
            // "newest N" still reflects the whole file. 4× limit gives slack
            // without unbounded growth.
            out.splice(0, out.length - limit);
        }
    }
    // Newest first.
    out.sort((a, b) => (a.ts < b.ts ? 1 : -1));
    return out.slice(0, limit);
}
//# sourceMappingURL=visits.js.map