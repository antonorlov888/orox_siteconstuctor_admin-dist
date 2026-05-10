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

import * as fs from 'node:fs';
import { loadConfig } from '../config';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

export interface DashboardStats {
  slug: string;
  unique_actors_today: number;
  unique_actors_7d: number;
  unique_actors_30d: number;
  top_routes: Array<{ route: string; count: number }>;
  status_buckets: { '2xx': number; '3xx': number; '4xx': number; '5xx': number };
  last_deploy_ts?: string;
  /** Total audit lines we processed (handy for sanity). */
  events_scanned: number;
}

export async function aggregateDashboard(slug: string): Promise<DashboardStats> {
  if (!SLUG_RE.test(slug)) throw new Error('invalid_slug');
  const cfg = loadConfig();
  const file = cfg.auditFile;

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const cutoff30 = now - 30 * dayMs;
  const cutoff7 = now - 7 * dayMs;
  const cutoff1 = now - 1 * dayMs;

  const today = new Set<string>();
  const week = new Set<string>();
  const month = new Set<string>();
  const routeCounts = new Map<string, number>();
  const statusBuckets = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
  let lastDeploy: string | undefined;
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
    let parsed: { slug?: string; ts?: string; route?: string; actor_ip?: string; status?: number };
    try { parsed = JSON.parse(line); } catch { return; }
    if (parsed.slug !== slug) return;
    events++;
    const tsMs = Date.parse(parsed.ts || '');
    if (Number.isNaN(tsMs)) return;
    if (tsMs < cutoff30) return;

    const ip = parsed.actor_ip || 'unknown';
    if (tsMs >= cutoff1) today.add(ip);
    if (tsMs >= cutoff7) week.add(ip);
    month.add(ip);

    const route = parsed.route || 'unknown';
    routeCounts.set(route, (routeCounts.get(route) ?? 0) + 1);

    const status = typeof parsed.status === 'number' ? parsed.status : 0;
    if (status >= 200 && status < 300) statusBuckets['2xx']++;
    else if (status >= 300 && status < 400) statusBuckets['3xx']++;
    else if (status >= 400 && status < 500) statusBuckets['4xx']++;
    else if (status >= 500) statusBuckets['5xx']++;

    // Last deploy: the canonical successful PUT to /sites/:slug.
    if (
      route === 'PUT /sites/:slug' &&
      status >= 200 && status < 300 &&
      (!lastDeploy || (parsed.ts && parsed.ts > lastDeploy))
    ) {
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
