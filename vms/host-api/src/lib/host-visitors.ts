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

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as readline from 'node:readline';
import { loadConfig } from '../config';

const MAX_AUDIT_BYTES = 4 * 1024 * 1024;

export interface VisitorSummary {
  generated_at: string;
  totals: {
    visits_24h: number;
    uniques_24h: number;
    visits_7d: number;
    uniques_7d: number;
  };
  per_site: Array<{
    slug: string;
    visits_24h: number;
    uniques_24h: number;
    visits_7d: number;
  }>;
  top_paths_24h: Array<{ path: string; slug: string; visits: number }>;
  top_documents_24h: Array<{
    slug: string;
    document_id: string;
    sessions: number;
    streams: number;
  }>;
  recent_visits: Array<{
    ts: string;
    slug: string;
    path: string;
    visitor_short: string;
    referer: string | null;
  }>;
}

interface VisitLineLite {
  ts?: string;
  slug?: string;
  visitor_id?: string;
  ip_ua_hash?: string;
  path?: string;
  referer?: string | null;
}

function isoMinusHours(h: number): string {
  return new Date(Date.now() - h * 60 * 60 * 1000).toISOString();
}

function visitorKey(v: VisitLineLite): string {
  return v.visitor_id || v.ip_ua_hash || `${v.slug}:${v.path}`;
}

function shortenVisitor(v: VisitLineLite): string {
  const id = v.visitor_id || '';
  if (id) return `vid ${id.slice(0, 8)}…`;
  const h = v.ip_ua_hash || '';
  if (h) return `hash ${h.slice(0, 8)}…`;
  return 'anonymous';
}

export async function buildVisitorSummary(): Promise<VisitorSummary> {
  const cfg = loadConfig();
  const cutoff24 = isoMinusHours(24);
  const cutoff7d = isoMinusHours(24 * 7);

  const visits24Bag = new Set<string>();
  const visits7dBag = new Set<string>();
  let visits24 = 0;
  let visits7d = 0;

  // Per-slug sets: keep visitors-per-slug separately so we don't
  // double-count a single visitor that hit two sites.
  const perSlug = new Map<
    string,
    { visits24: number; uniques24: Set<string>; visits7d: number }
  >();

  const pathCounts = new Map<string, { slug: string; count: number }>();
  const recentLines: VisitLineLite[] = [];
  const RECENT_BUF = 50;

  // Single pass over the visits log.
  let stream: fs.ReadStream;
  try {
    stream = fs.createReadStream(cfg.visitsFile, { encoding: 'utf8' });
  } catch {
    return emptySummary();
  }
  try {
    const rl = readline.createInterface({ input: stream });
    for await (const raw of rl) {
      if (!raw) continue;
      let line: VisitLineLite;
      try { line = JSON.parse(raw) as VisitLineLite; } catch { continue; }
      if (!line.ts || !line.slug) continue;
      const within24 = line.ts >= cutoff24;
      const within7d = line.ts >= cutoff7d;
      if (!within7d) continue;

      const k = visitorKey(line);
      if (within24) {
        visits24++;
        visits24Bag.add(k);
        const p = line.path || '/';
        const pk = `${line.slug}|${p}`;
        const cur = pathCounts.get(pk);
        if (cur) cur.count++;
        else pathCounts.set(pk, { slug: line.slug, count: 1 });
      }
      visits7d++;
      visits7dBag.add(k);

      let bucket = perSlug.get(line.slug);
      if (!bucket) {
        bucket = { visits24: 0, uniques24: new Set(), visits7d: 0 };
        perSlug.set(line.slug, bucket);
      }
      if (within24) { bucket.visits24++; bucket.uniques24.add(k); }
      bucket.visits7d++;

      // Newest-first via simple insert + truncate. Stream is forward-only
      // so we keep the last N lines we saw.
      recentLines.push(line);
      if (recentLines.length > RECENT_BUF * 4) {
        recentLines.splice(0, recentLines.length - RECENT_BUF * 2);
      }
    }
  } catch {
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
  const docs = new Map<string, { sessions: number; streams: number }>();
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
        if (!raw) continue;
        let entry: { ts?: string; route?: string; slug?: string; document_id?: string };
        try { entry = JSON.parse(raw); } catch { continue; }
        if (!entry.ts || entry.ts < cutoff24) continue;
        if (!entry.slug || !entry.document_id) continue;
        const key = `${entry.slug}|${entry.document_id}`;
        let bucket = docs.get(key);
        if (!bucket) { bucket = { sessions: 0, streams: 0 }; docs.set(key, bucket); }
        if (typeof entry.route === 'string') {
          if (entry.route.includes('mint-token')) bucket.sessions++;
          else if (entry.route.includes('pdf-stream')) bucket.streams++;
        }
      }
    } finally {
      await fh.close();
    }
  } catch {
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

function emptySummary(): VisitorSummary {
  return {
    generated_at: new Date().toISOString(),
    totals: { visits_24h: 0, uniques_24h: 0, visits_7d: 0, uniques_7d: 0 },
    per_site: [],
    top_paths_24h: [],
    top_documents_24h: [],
    recent_visits: [],
  };
}
