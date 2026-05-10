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
exports.audit = audit;
exports._resetAuditChain = _resetAuditChain;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const node_crypto_1 = require("node:crypto");
const config_1 = require("../config");
// v0.0.27 — re-audit caught: the host audit log is mutable. ff-host can
// truncate the file; an attacker who lands on the host can rewrite history.
// We add three layers:
//
//   1. HMAC chain — each line carries `prev` (HMAC of previous line) +
//      `mac` (HMAC of this line + prev). A reviewer pulling the file off
//      can verify the chain end-to-end with the shared FF_AUDIT_SECRET.
//      Tampering with any line breaks every line after it.
//
//   2. Append-only filesystem flag — bootstrap.sh sets `chattr +a` on
//      /var/log/ff-host-audit.jsonl. Even root cannot truncate or
//      overwrite (only append) until `chattr -a` is run, which itself
//      requires CAP_LINUX_IMMUTABLE.
//
//   3. SIEM forwarder hook — when FF_AUDIT_SIEM_URL is set, every line
//      is also POSTed to the customer's SIEM (Splunk HEC, Elastic, etc).
//      Independent storage outside the host's filesystem.
//
// We do NOT swallow audit-write failures any more. Re-audit was right
// that silent loss = the attacker's friend. A failed audit write returns
// `false` to the caller; the caller decides whether to fail the request.
const HMAC_ALGO = 'sha256';
let lastMac = null;
function computeMac(secret, prev, line) {
    return (0, node_crypto_1.createHmac)(HMAC_ALGO, secret).update(prev).update('|').update(line).digest('hex');
}
/**
 * Append a new audit line. Returns true on success, false on any failure
 * (caller logs/escalates as it sees fit). Never throws.
 */
let cachedSecret = null;
function loadAuditSecret() {
    if (cachedSecret !== null)
        return cachedSecret;
    // Prefer the explicit secret file (mode 0400, ff-host-owned). Fall back
    // to the env var for tests + dev. Empty string ⇒ chain is degraded.
    const file = process.env.FF_AUDIT_SECRET_FILE ?? '/etc/ff-host/audit_secret';
    try {
        cachedSecret = fs.readFileSync(file, 'utf8').trim();
    }
    catch {
        cachedSecret = process.env.FF_AUDIT_SECRET ?? '';
    }
    return cachedSecret;
}
function audit(entry) {
    const cfg = (0, config_1.loadConfig)();
    const secret = loadAuditSecret();
    if (!secret) {
        // v0.0.28 — fail closed in production. The chain has no value if any
        // process can degrade it to mac:'' by missing the secret. Operators
        // who absolutely need to write degraded lines (recovery scenarios)
        // can opt back in with FF_AUDIT_ALLOW_UNCHAINED=1.
        if (process.env.FF_AUDIT_ALLOW_UNCHAINED === '1') {
            process.stderr.write('audit: FF_AUDIT_SECRET missing AND FF_AUDIT_ALLOW_UNCHAINED=1 — writing degraded line.\n');
        }
        else {
            process.stderr.write('audit: FF_AUDIT_SECRET missing — refusing to write. Drop a 32+ char hex string at /etc/ff-host/audit_secret (mode 0400, ff-host owned), or set FF_AUDIT_ALLOW_UNCHAINED=1 only for recovery.\n');
            return false;
        }
    }
    try {
        fs.mkdirSync(path.dirname(cfg.auditFile), { recursive: true });
        // Read the last mac on first call (process startup), then keep it cached.
        if (lastMac === null) {
            try {
                const tail = fs.readFileSync(cfg.auditFile, 'utf8').trim().split('\n');
                const last = tail[tail.length - 1];
                if (last) {
                    const parsed = JSON.parse(last);
                    lastMac = parsed.mac ?? '';
                }
                else {
                    lastMac = '';
                }
            }
            catch {
                lastMac = '';
            }
        }
        const lineSerialized = JSON.stringify(entry);
        const mac = secret ? computeMac(secret, lastMac, lineSerialized) : '';
        const chained = { ...entry, prev: lastMac, mac };
        fs.appendFileSync(cfg.auditFile, JSON.stringify(chained) + '\n', { mode: 0o640 });
        lastMac = mac;
        // Best-effort SIEM forwarding (fire-and-forget; cheaper than blocking
        // the request on a remote endpoint we don't control).
        if (process.env.FF_AUDIT_SIEM_URL) {
            fetch(process.env.FF_AUDIT_SIEM_URL, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    ...(process.env.FF_AUDIT_SIEM_TOKEN
                        ? { authorization: `Splunk ${process.env.FF_AUDIT_SIEM_TOKEN}` }
                        : {}),
                },
                body: JSON.stringify({ event: chained, host: process.env.HOSTNAME ?? 'unknown' }),
            }).catch(() => { });
        }
        return true;
    }
    catch (e) {
        process.stderr.write(`audit_write_failed: ${e.message}\n`);
        return false;
    }
}
/**
 * Test/recovery helper. Call once at process start to force re-reading the
 * tail of the audit file (e.g. after an external rotation).
 */
function _resetAuditChain() {
    lastMac = null;
}
//# sourceMappingURL=audit.js.map