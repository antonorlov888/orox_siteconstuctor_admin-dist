// v0.0.78 — per-document investor activity reader.
//
// Source of truth: /var/log/ff-host-audit.jsonl (the same HMAC-chained
// log that already records every host-api request). Lines whose
// `event_type` starts with `pdf_` are read by `aggregateActivity()` and
// summed into per-document, per-viewer rows for the admin Activity tab.
//
// Why the same file: the HMAC chain is the integrity guarantee
// auditors look at; viewer events benefit from the same tamper-evidence
// for free. The trade-off is that activity reads must scan the whole
// file. With one line per page-turn (≤200 events per long PDF view) the
// file grows ~100 KiB / GB-PDF over a year — comfortably scannable.
//
// Aggregation contract:
//   * Per (slug, document_id, viewer_email) → total session count, sum
//     of dwell_ms, last_seen ISO-8601, page-by-page dwell breakdown.
//   * `pdf_view_started` opens a session keyed by (sid, viewer);
//     `pdf_view_finished` closes it (or 30 min of silence does).
//   * Sessions that never close are still counted with whatever dwell
//     data arrived; the UI shows them as "in progress".

import * as fs from 'node:fs';
import { loadConfig } from '../config';

export interface ActivityFilter {
  /** Required — only events for this site count. */
  slug: string;
  /** Optional — narrow to one document. */
  documentId?: string;
  /** Optional — earliest event ts to include (ISO-8601). */
  since?: string;
}

export interface ViewerSummary {
  viewer_email: string;
  /** Approx — count of distinct sessions seen. */
  sessions: number;
  /** Sum of dwell_ms across every page in every session. */
  total_dwell_ms: number;
  /** Last event ts, ISO-8601. */
  last_seen: string;
  /** First event ts. */
  first_seen: string;
  /** Per-page dwell sum (page → total_dwell_ms). Sparse — pages never
   *  visited are absent. */
  per_page_dwell_ms: Record<number, number>;
  /** Optional — most recent IP we saw (already masked). */
  last_ip_masked?: string;
  /** v0.0.97 B17 — most recent unmasked IP for the operator surface. The
   *  audit log line already records `actor_ip` (full req.ip); we surface it
   *  through to the admin Activity tab. The masked field stays populated for
   *  back-compat / watermarks. */
  last_ip?: string;
}

export interface DocumentActivity {
  document_id: string;
  total_sessions: number;
  unique_viewers: number;
  viewers: ViewerSummary[];
}

/**
 * Stream the audit file once, filter to the requested slug (+ doc, + ts),
 * and reduce. Returns one DocumentActivity per document_id seen.
 *
 * Reads via createReadStream + line buffering so even multi-MB audit
 * files don't materialise in memory. Tested via the in-process scratch
 * harness (admin/tests/host-api-activity.test.ts).
 */
export async function aggregateActivity(filter: ActivityFilter): Promise<DocumentActivity[]> {
  const cfg = loadConfig();
  const file = cfg.auditFile;
  if (!fs.existsSync(file)) return [];

  const sinceMs = filter.since ? Date.parse(filter.since) : 0;
  // Map: docId → viewerEmail → ViewerSummary mutable accumulator
  const docs = new Map<string, Map<string, ViewerSummary>>();
  // session-distinct counter: docId|viewerEmail → Set of session ids
  const sessions = new Map<string, Set<string>>();

  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  let buf = '';

  await new Promise<void>((resolve, reject) => {
    stream.on('data', (chunk) => {
      buf += chunk;
      let idx = buf.indexOf('\n');
      while (idx >= 0) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 1);
        idx = buf.indexOf('\n');
        if (line) processLine(line);
      }
    });
    stream.on('end', () => {
      if (buf.trim()) processLine(buf);
      resolve();
    });
    stream.on('error', reject);
  });

  function processLine(line: string): void {
    let parsed: any;
    try { parsed = JSON.parse(line); } catch { return; }
    if (!parsed || typeof parsed !== 'object') return;
    if (parsed.slug !== filter.slug) return;
    const et = parsed.event_type;
    if (et !== 'pdf_view_started' && et !== 'pdf_view_finished' && et !== 'pdf_page_dwell') return;
    const docId = parsed.document_id;
    if (typeof docId !== 'string') return;
    if (filter.documentId && docId !== filter.documentId) return;
    if (sinceMs && Date.parse(parsed.ts) < sinceMs) return;

    const email = (parsed.viewer_email as string) || 'anonymous';
    const ts = parsed.ts as string;

    if (!docs.has(docId)) docs.set(docId, new Map());
    const viewers = docs.get(docId)!;
    if (!viewers.has(email)) {
      viewers.set(email, {
        viewer_email: email,
        sessions: 0,
        total_dwell_ms: 0,
        last_seen: ts,
        first_seen: ts,
        per_page_dwell_ms: {},
      });
    }
    const v = viewers.get(email)!;
    if (ts > v.last_seen) v.last_seen = ts;
    if (ts < v.first_seen) v.first_seen = ts;
    if (typeof parsed.viewer_ip_masked === 'string') v.last_ip_masked = parsed.viewer_ip_masked;
    // v0.0.97 B17 — operator (fund admin) is allowed to see full IPs. The
    // masked field stays for the watermark + public surface; this one feeds
    // the admin Activity tab.
    if (typeof parsed.actor_ip === 'string' && parsed.actor_ip !== 'unknown') {
      v.last_ip = parsed.actor_ip;
    }

    const sessionKey = `${docId}|${email}`;
    if (!sessions.has(sessionKey)) sessions.set(sessionKey, new Set());
    const sids = sessions.get(sessionKey)!;
    if (typeof parsed.session_id === 'string') sids.add(parsed.session_id);

    if (et === 'pdf_page_dwell' && typeof parsed.page === 'number' && typeof parsed.dwell_ms === 'number') {
      const ms = Math.max(0, Math.min(parsed.dwell_ms, 60 * 60 * 1000)); // clamp 1h max
      v.total_dwell_ms += ms;
      v.per_page_dwell_ms[parsed.page] = (v.per_page_dwell_ms[parsed.page] || 0) + ms;
    }
  }

  // Materialise with session counts.
  const out: DocumentActivity[] = [];
  for (const [docId, viewers] of docs) {
    const arr: ViewerSummary[] = [];
    for (const v of viewers.values()) {
      const key = `${docId}|${v.viewer_email}`;
      v.sessions = sessions.get(key)?.size ?? 0;
      arr.push(v);
    }
    arr.sort((a, b) => b.last_seen.localeCompare(a.last_seen));
    out.push({
      document_id: docId,
      total_sessions: arr.reduce((acc, v) => acc + v.sessions, 0),
      unique_viewers: arr.length,
      viewers: arr,
    });
  }
  out.sort((a, b) => b.total_sessions - a.total_sessions);
  return out;
}

/** Render an aggregated activity view as CSV for the Export button. The
 *  column order is fixed so the operator's spreadsheet pivot still works
 *  when we add more event types later. */
export function activityToCsv(rows: DocumentActivity[]): string {
  const header = ['document_id', 'viewer_email', 'sessions', 'total_dwell_ms', 'first_seen', 'last_seen', 'last_ip', 'last_ip_masked'];
  const lines = [header.join(',')];
  for (const doc of rows) {
    for (const v of doc.viewers) {
      lines.push([
        csv(doc.document_id),
        csv(v.viewer_email),
        v.sessions,
        v.total_dwell_ms,
        csv(v.first_seen),
        csv(v.last_seen),
        csv(v.last_ip || ''),
        csv(v.last_ip_masked || ''),
      ].join(','));
    }
  }
  return lines.join('\n') + '\n';
}

function csv(s: string | number | undefined): string {
  if (s === undefined) return '';
  const str = String(s);
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}
