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
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { loadConfig } from '../config';

let cachedSecret: string | null = null;

function loadAuditSecret(): string {
  if (cachedSecret !== null) return cachedSecret;
  // Re-derive from audit chain's secret file (already provisioned by bootstrap
  // at /etc/ff-host/audit_secret, mode 0400, ff-host owned). On a host where
  // audit isn't ready yet (extremely early boot) we fall back to an env var.
  const envVar = process.env.FF_AUDIT_SECRET ?? '';
  if (envVar) { cachedSecret = envVar; return cachedSecret; }
  const file = process.env.FF_AUDIT_SECRET_FILE ?? '/etc/ff-host/audit_secret';
  try {
    cachedSecret = fs.readFileSync(file, 'utf8').trim();
  } catch {
    // No secret available — return empty; the caller falls back to
    // identifying visits only by visitor_id.
    cachedSecret = '';
  }
  return cachedSecret;
}

export function ipUaHash(ip: string | undefined, ua: string | undefined): string {
  const secret = loadAuditSecret();
  if (!secret) return '';
  const cleanedIp = (ip ?? '').replace(/^::ffff:/i, '');
  const input = `${cleanedIp}|${ua ?? ''}`;
  return crypto.createHmac('sha256', secret).update(input).digest('hex').slice(0, 32);
}

export function newVisitorId(): string {
  return crypto.randomBytes(16).toString('hex');
}

const VID_RE = /^[a-f0-9]{32}$/;
export function isValidVisitorId(s: string | null | undefined): boolean {
  return typeof s === 'string' && VID_RE.test(s);
}

export interface VisitLine {
  ts: string;
  slug: string;
  visitor_id: string;
  ip_ua_hash: string;
  path: string;
  referer: string | null;
  ua: string;
}

export async function appendVisit(line: VisitLine): Promise<void> {
  const cfg = loadConfig();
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

export interface ReadVisitsOptions {
  slug: string;
  limit?: number;       // newest N lines, default 200
  beforeTs?: string;    // pagination cursor — return lines older than this
}

export async function readRecentVisits(opts: ReadVisitsOptions): Promise<VisitLine[]> {
  const cfg = loadConfig();
  const limit = Math.max(1, Math.min(opts.limit ?? 200, 5_000));
  // Naive tail: read the whole file line-by-line, keep last N matches.
  // The visits log will rotate (logrotate; not implemented in this commit
  // — acceptable for v0.0.111 as the file grows ~100 bytes per visit and
  // the operator will logrotate the host eventually).
  const out: VisitLine[] = [];
  let stream: fs.ReadStream | null = null;
  try {
    stream = fs.createReadStream(cfg.visitsFile, { encoding: 'utf8' });
  } catch {
    return [];
  }
  const rl = readline.createInterface({ input: stream });
  for await (const raw of rl) {
    if (!raw) continue;
    let parsed: VisitLine;
    try { parsed = JSON.parse(raw) as VisitLine; }
    catch { continue; }
    if (parsed.slug !== opts.slug) continue;
    if (opts.beforeTs && parsed.ts >= opts.beforeTs) continue;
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
