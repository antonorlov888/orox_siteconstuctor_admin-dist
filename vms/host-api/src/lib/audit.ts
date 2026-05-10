import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHmac } from 'node:crypto';
import { loadConfig } from '../config';

export interface AuditEntry {
  ts: string;             // ISO-8601
  route: string;          // e.g. "PUT /sites/:slug"
  slug?: string;
  actor_ip: string;
  status: number;
  note?: string;
  // v0.0.78 — optional viewer-event fields. Set by the PDF viewer client
  // through POST /sites/:slug/documents/:id/event. Aggregated by the
  // admin-facing GET /sites/:slug/activity. None of these fields are
  // required, so existing audit lines stay shape-equivalent.
  event_type?: 'pdf_view_started' | 'pdf_view_finished' | 'pdf_page_dwell';
  document_id?: string;
  session_id?: string;
  viewer_email?: string;
  viewer_ip_masked?: string;
  page?: number;
  dwell_ms?: number;
}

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

let lastMac: string | null = null;

function computeMac(secret: string, prev: string, line: string): string {
  return createHmac(HMAC_ALGO, secret).update(prev).update('|').update(line).digest('hex');
}

interface ChainedLine extends AuditEntry {
  prev: string;
  mac: string;
}

/**
 * Append a new audit line. Returns true on success, false on any failure
 * (caller logs/escalates as it sees fit). Never throws.
 */
let cachedSecret: string | null = null;
function loadAuditSecret(): string {
  if (cachedSecret !== null) return cachedSecret;
  // Prefer the explicit secret file (mode 0400, ff-host-owned). Fall back
  // to the env var for tests + dev. Empty string ⇒ chain is degraded.
  const file = process.env.FF_AUDIT_SECRET_FILE ?? '/etc/ff-host/audit_secret';
  try {
    cachedSecret = fs.readFileSync(file, 'utf8').trim();
  } catch {
    cachedSecret = process.env.FF_AUDIT_SECRET ?? '';
  }
  return cachedSecret;
}

export function audit(entry: AuditEntry): boolean {
  const cfg = loadConfig();
  const secret = loadAuditSecret();
  if (!secret) {
    // v0.0.28 — fail closed in production. The chain has no value if any
    // process can degrade it to mac:'' by missing the secret. Operators
    // who absolutely need to write degraded lines (recovery scenarios)
    // can opt back in with FF_AUDIT_ALLOW_UNCHAINED=1.
    if (process.env.FF_AUDIT_ALLOW_UNCHAINED === '1') {
      process.stderr.write(
        'audit: FF_AUDIT_SECRET missing AND FF_AUDIT_ALLOW_UNCHAINED=1 — writing degraded line.\n',
      );
    } else {
      process.stderr.write(
        'audit: FF_AUDIT_SECRET missing — refusing to write. Drop a 32+ char hex string at /etc/ff-host/audit_secret (mode 0400, ff-host owned), or set FF_AUDIT_ALLOW_UNCHAINED=1 only for recovery.\n',
      );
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
          const parsed = JSON.parse(last) as Partial<ChainedLine>;
          lastMac = parsed.mac ?? '';
        } else {
          lastMac = '';
        }
      } catch {
        lastMac = '';
      }
    }
    const lineSerialized = JSON.stringify(entry);
    const mac = secret ? computeMac(secret, lastMac, lineSerialized) : '';
    const chained: ChainedLine = { ...entry, prev: lastMac, mac };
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
      }).catch(() => {/* swallow — SIEM unreachable doesn't fail the request */});
    }
    return true;
  } catch (e) {
    process.stderr.write(`audit_write_failed: ${(e as Error).message}\n`);
    return false;
  }
}

/**
 * Test/recovery helper. Call once at process start to force re-reading the
 * tail of the audit file (e.g. after an external rotation).
 */
export function _resetAuditChain(): void {
  lastMac = null;
}
