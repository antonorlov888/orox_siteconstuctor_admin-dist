import { prisma } from './db';
import { decrypt } from './crypto';
import { getTunnel } from './tunnel';
import type { SiteConfig } from '@/types/blocks';

/**
 * Typed client for host-api. Every request goes over an SSH local port-forward
 * so we only ever dial `http://127.0.0.1:<local>/…` — never the host's public
 * IP on port 3001.
 *
 * Host-api contract (monorepo, vms/host-api/src/routes/*):
 *   GET    /healthz                                    -> {ok:true}
 *   GET    /capabilities                               -> {renderer_version, supported_schema_versions:[1,2]}
 *   GET    /sites                                      -> {sites:[{slug, version, updated_at}]}
 *   GET    /sites/:slug                                -> SiteConfig
 *   PUT    /sites/:slug                                <- SiteConfig  -> {ok,version,root}
 *   PUT    /sites/:slug/assets/:name   (raw body, image/*)     -> {ok,path,size}
 *   PUT    /sites/:slug/documents/:id  (raw body, application/pdf) -> {ok,path,size}
 *   DELETE /sites/:slug/documents/:id                  -> {ok}
 *   POST   /sites/:slug/domains        <- {domain}     -> {ok, domain}
 *   DELETE /sites/:slug/domains                        -> {ok}
 */

export interface Capabilities {
  renderer_version: string;
  supported_schema_versions: number[];
  // v0.0.75 — populated by host-api from /var/lib/ff-host/cert_expiry.json.
  // Older hosts return undefined; admin treats that as "no signal" and
  // leaves the existing cert columns untouched.
  cert_expires_at?: string | null;
  cert_min_days_remaining?: number | null;
  cert_checked_at?: string | null;
}
export interface HostSiteSummary {
  slug: string;
  version: number;
  updated_at: string;
}

export class HostApiError extends Error {
  constructor(
    public status: number,
    public body: string,
    public endpoint: string
  ) {
    super(`host-api ${endpoint} -> ${status}: ${body.slice(0, 200)}`);
  }
}

async function bearerFor(hostId: string): Promise<string> {
  const row = await prisma.hostVM.findUnique({
    where: { id: hostId },
    select: { encrypted_api_token: true, key_version: true },
  });
  if (!row?.encrypted_api_token) {
    throw new Error(
      `host ${hostId} has no api token yet (still bootstrapping?)`
    );
  }
  return decrypt(row.encrypted_api_token, hostId, row.key_version);
}

async function req<T>(
  hostId: string,
  method: string,
  path: string,
  body?: BodyInit | null,
  extraHeaders: Record<string, string> = {}
): Promise<T> {
  const { port } = await getTunnel(hostId);
  const token = await bearerFor(hostId);
  const url = `http://127.0.0.1:${port}${path}`;
  const callerSetsCT = Object.keys(extraHeaders).some(
    (h) => h.toLowerCase() === 'content-type'
  );
  const autoJson =
    body &&
    !callerSetsCT &&
    !(body instanceof FormData) &&
    !(body instanceof Blob) &&
    !(body instanceof ArrayBuffer) &&
    !ArrayBuffer.isView(body as ArrayBufferView);
  const res = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(autoJson ? { 'content-type': 'application/json' } : {}),
      ...extraHeaders,
    },
    body,
    // Explicitly no redirect, no caching.
    redirect: 'manual',
    cache: 'no-store',
  });
  if (res.status < 200 || res.status >= 300) {
    const text = await res.text().catch(() => '');
    throw new HostApiError(res.status, text, `${method} ${path}`);
  }
  const ct = res.headers.get('content-type') ?? '';
  if (ct.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

/**
 * v0.0.83 — like req() but returns the raw Response so the caller can
 * stream binary payloads (compliance bundle tar.gz). Throws HostApiError
 * on non-2xx; otherwise returns { buffer, contentType, contentDisposition }.
 */
async function reqRaw(
  hostId: string,
  method: string,
  path: string,
): Promise<{ buffer: Buffer; contentType: string; contentDisposition: string }> {
  const { port } = await getTunnel(hostId);
  const token = await bearerFor(hostId);
  const url = `http://127.0.0.1:${port}${path}`;
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}` },
    redirect: 'manual',
    cache: 'no-store',
  });
  if (res.status < 200 || res.status >= 300) {
    const text = await res.text().catch(() => '');
    throw new HostApiError(res.status, text, `${method} ${path}`);
  }
  const ab = await res.arrayBuffer();
  return {
    buffer: Buffer.from(ab),
    contentType: res.headers.get('content-type') ?? 'application/octet-stream',
    contentDisposition: res.headers.get('content-disposition') ?? 'attachment',
  };
}

/** Sometimes used before token exists (e.g. during bootstrap smoke-test). */
async function reqNoAuth<T>(
  hostId: string,
  method: string,
  path: string
): Promise<T> {
  const { port } = await getTunnel(hostId);
  const url = `http://127.0.0.1:${port}${path}`;
  const res = await fetch(url, { method, cache: 'no-store', redirect: 'manual' });
  if (res.status < 200 || res.status >= 300) {
    const text = await res.text().catch(() => '');
    throw new HostApiError(res.status, text, `${method} ${path}`);
  }
  return (await res.json()) as T;
}

// ----- high-level API ---------------------------------------------------

export const hostClient = {
  healthz(hostId: string) {
    return reqNoAuth<{ ok: boolean }>(hostId, 'GET', '/healthz');
  },
  capabilities(hostId: string) {
    return req<Capabilities>(hostId, 'GET', '/capabilities');
  },
  listSites(hostId: string) {
    return req<{ sites: HostSiteSummary[] }>(hostId, 'GET', '/sites');
  },
  getSiteConfig(hostId: string, slug: string) {
    // T-01: host-api serves SiteConfig at /sites/:slug (no /config suffix)
    return req<SiteConfig>(hostId, 'GET', `/sites/${encodeURIComponent(slug)}`);
  },
  /**
   * Stage 3a — delete a site from the host. Host-api DELETE /sites/:slug
   * removes /var/sites/<slug>/ and every /var/www/<slug>{,.new,.prev}/ tree,
   * plus the per-slug nginx include if present. Admin is responsible for
   * removing DB-side Domain rows pointing at the slug afterwards.
   *
   * v0.0.74 — host now reports bytes_freed + which paths were removed +
   * whether nginx was reloaded. Older hosts return only {ok:true}; admin
   * defaults the new fields to 0/false in that case.
   */
  deleteSite(hostId: string, slug: string) {
    return req<{
      ok: boolean;
      bytes_freed?: number;
      removed?: { sites: boolean; www: boolean; www_new: boolean; www_prev: boolean; nginx_conf: boolean };
      nginx_reloaded?: boolean;
    }>(
      hostId,
      'DELETE',
      `/sites/${encodeURIComponent(slug)}`
    );
  },
  putSiteConfig(hostId: string, slug: string, config: SiteConfig) {
    // T-01: host-api expects PUT /sites/:slug
    return req<{ ok: boolean; version: number; root: string }>(
      hostId,
      'PUT',
      `/sites/${encodeURIComponent(slug)}`,
      JSON.stringify(config)
    );
  },
  /**
   * v0.0.86 — point-in-time host stats (disk / RAM / loadavg / uptime).
   * Bearer-protected. Cheap to call; the host returns synchronously
   * from `os.*` + `fs.statfs`.
   */
  getHostStats(hostId: string) {
    return req<{
      ts: string;
      sites_disk: { total: number; free: number; used: number; pct_used: number };
      ram: { total: number; free: number; used: number; pct_used: number };
      loadavg: [number, number, number];
      uptime_seconds: number;
      cpus: number;
    }>(hostId, 'GET', '/host-stats');
  },
  /**
   * v0.0.85 — fail2ban ban list + admin ops. Bearer-protected.
   * v0.0.127 — response now also carries per-jail history counters
   * (`jails`) so the panel surfaces auto-bans whose `bantime` has
   * already expired. Old `banned` field preserved for back-compat.
   */
  listBans(hostId: string) {
    return req<{
      banned: Array<{ ip: string; jail: string }>;
      jails?: Array<{
        jail: string;
        exists: boolean;
        currently_banned: number;
        total_banned: number;
        currently_failed: number;
        total_failed: number;
        banned_ips: string[];
      }>;
    }>(
      hostId, 'GET', '/fail2ban/banned',
    );
  },
  /**
   * v0.0.127 — host-wide visitor analytics summary. Aggregates visit
   * counts, top paths, top documents, and recent activity across every
   * site on the host into one payload. Bearer-protected.
   */
  getVisitorSummary(hostId: string) {
    return req<{
      generated_at: string;
      totals: { visits_24h: number; uniques_24h: number; visits_7d: number; uniques_7d: number };
      per_site: Array<{ slug: string; visits_24h: number; uniques_24h: number; visits_7d: number }>;
      top_paths_24h: Array<{ path: string; slug: string; visits: number }>;
      top_documents_24h: Array<{ slug: string; document_id: string; sessions: number; streams: number }>;
      recent_visits: Array<{ ts: string; slug: string; path: string; visitor_short: string; referer: string | null }>;
    }>(hostId, 'GET', '/host-visitors-summary');
  },
  /**
   * v0.0.127 — recent ban/unban events parsed from /var/log/fail2ban.log
   * on the host. Newest first, bounded by `limit` (server caps at 500).
   */
  listBanEvents(hostId: string, limit = 100) {
    return req<{
      events: Array<{
        ts: string;
        jail: string;
        action: 'ban' | 'unban' | 'found' | 'restore' | 'other';
        ip: string;
      }>;
    }>(hostId, 'GET', `/fail2ban/events?limit=${encodeURIComponent(String(limit))}`);
  },
  unbanIp(hostId: string, ip: string, jail: string) {
    return req<{ ok: boolean; error?: string }>(
      hostId, 'POST', '/fail2ban/unban', JSON.stringify({ ip, jail }),
    );
  },
  banIp(hostId: string, ip: string, jail: string) {
    return req<{ ok: boolean; error?: string }>(
      hostId, 'POST', '/fail2ban/ban', JSON.stringify({ ip, jail }),
    );
  },
  /**
   * v0.0.84 — site dashboard stats (visitor counts, top routes, last
   * deploy). Bearer-protected; admin reads through the SSH tunnel.
   */
  getSiteDashboard(hostId: string, slug: string) {
    return req<{
      slug: string;
      unique_actors_today: number;
      unique_actors_7d: number;
      unique_actors_30d: number;
      top_routes: Array<{ route: string; count: number }>;
      status_buckets: { '2xx': number; '3xx': number; '4xx': number; '5xx': number };
      last_deploy_ts?: string;
      events_scanned: number;
    }>(hostId, 'GET', `/sites/${encodeURIComponent(slug)}/dashboard`);
  },
  /**
   * v0.0.83 — fetch the compliance-bundle tar.gz as raw bytes. Returns a
   * Buffer so the admin route can stream it back to the operator without
   * the host-client trying to JSON-parse a binary blob.
   */
  fetchComplianceBundle(hostId: string, slug: string) {
    return reqRaw(hostId, 'GET', `/sites/${encodeURIComponent(slug)}/compliance-bundle`);
  },
  /**
   * v0.0.80 — manage the per-site investor list. All four routes flow
   * over the SSH tunnel; bearer auth is the host's gate.
   */
  listInvestors(hostId: string, slug: string) {
    return req<{ emails: string[] }>(
      hostId, 'GET', `/sites/${encodeURIComponent(slug)}/investor/list`,
    );
  },
  addInvestor(hostId: string, slug: string, email: string) {
    return req<{ added: boolean; email: string }>(
      hostId, 'POST', `/sites/${encodeURIComponent(slug)}/investor/list`,
      JSON.stringify({ email }),
    );
  },
  removeInvestor(hostId: string, slug: string, email: string) {
    return req<{ removed: boolean; email: string }>(
      hostId, 'DELETE',
      `/sites/${encodeURIComponent(slug)}/investor/list/${encodeURIComponent(email)}`,
    );
  },
  /** Mint a magic-link path the GP can paste into an email. */
  previewInvestorLink(hostId: string, slug: string, email: string) {
    return req<{ token: string; path: string; expires_in: number }>(
      hostId, 'POST',
      `/sites/${encodeURIComponent(slug)}/investor/preview-link`,
      JSON.stringify({ email }),
    );
  },
  /**
   * v0.0.79 — list Q&A threads for a site. Bearer auth gives the admin
   * the unscrubbed view (including hidden threads + raw asker emails);
   * host-api branches on the Authorization header.
   */
  listQA(hostId: string, slug: string) {
    return req<{
      threads: Array<{
        question: { id: string; ts: string; slug: string; asker_email: string; body: string; asker_ip_masked?: string };
        answers: Array<{ id: string; ts: string; slug: string; question_id: string; body: string; author_email?: string }>;
        status: 'open' | 'answered' | 'hidden' | 'closed';
      }>;
    }>(hostId, 'GET', `/sites/${encodeURIComponent(slug)}/qa`);
  },
  postQAAnswer(hostId: string, slug: string, questionId: string, body: string, authorEmail?: string) {
    return req<{ id: string; ts: string }>(
      hostId,
      'POST',
      `/sites/${encodeURIComponent(slug)}/qa/${encodeURIComponent(questionId)}/answer`,
      JSON.stringify({ body, author_email: authorEmail }),
    );
  },
  setQAStatus(hostId: string, slug: string, questionId: string, status: 'open' | 'hidden' | 'closed') {
    return req<{ id: string; ts: string }>(
      hostId,
      'POST',
      `/sites/${encodeURIComponent(slug)}/qa/${encodeURIComponent(questionId)}/status`,
      JSON.stringify({ status }),
    );
  },
  /**
   * v0.0.78 — pull aggregated PDF activity for a site through the SSH
   * tunnel. Host scans `/var/log/ff-host-audit.jsonl` for `pdf_view_*`
   * lines and groups by (document_id, viewer_email). Bearer-protected.
   * Pass `format='csv'` to get a flat CSV body instead of JSON.
   */
  getSiteActivity(
    hostId: string,
    slug: string,
    opts: { documentId?: string; since?: string; format?: 'json' | 'csv' } = {},
  ) {
    const qp = new URLSearchParams();
    if (opts.documentId) qp.set('document_id', opts.documentId);
    if (opts.since) qp.set('since', opts.since);
    if (opts.format) qp.set('format', opts.format);
    const q = qp.toString() ? `?${qp.toString()}` : '';
    return req<{
      documents: Array<{
        document_id: string;
        total_sessions: number;
        unique_viewers: number;
        viewers: Array<{
          viewer_email: string;
          sessions: number;
          total_dwell_ms: number;
          first_seen: string;
          last_seen: string;
          per_page_dwell_ms: Record<number, number>;
          last_ip_masked?: string;
          last_ip?: string;
        }>;
      }>;
    }>(
      hostId,
      'GET',
      `/sites/${encodeURIComponent(slug)}/activity${q}`,
    );
  },
  async uploadAsset(
    hostId: string,
    slug: string,
    asset: { name: string; type: string; buffer: Buffer }
  ) {
    // T-03: host-api expects PUT /sites/:slug/assets/:name with raw bytes
    // and the appropriate image Content-Type. :name must match ID_RE
    // (letters, digits, _, -; 1..64).
    const bytes = new Uint8Array(asset.buffer);
    return req<{ ok: boolean; path: string; size: number }>(
      hostId,
      'PUT',
      `/sites/${encodeURIComponent(slug)}/assets/${encodeURIComponent(asset.name)}`,
      bytes,
      { 'content-type': asset.type }
    );
  },
  async uploadDocument(
    hostId: string,
    slug: string,
    doc: { id: string; buffer: Buffer }
  ) {
    // T-03: host-api expects PUT /sites/:slug/documents/:id with raw PDF bytes.
    // :id must match ID_RE (letters, digits, _, -; 1..64).
    const bytes = new Uint8Array(doc.buffer);
    return req<{ ok: boolean; path: string; size: number }>(
      hostId,
      'PUT',
      `/sites/${encodeURIComponent(slug)}/documents/${encodeURIComponent(doc.id)}`,
      bytes,
      { 'content-type': 'application/pdf' }
    );
  },
  attachDomain(hostId: string, fqdn: string, slug: string) {
    // T-02: host-api owns the site→domain relation at /sites/:slug/domains
    // and expects {domain} not {fqdn}.
    return req<{ ok: boolean; domain: string }>(
      hostId,
      'POST',
      `/sites/${encodeURIComponent(slug)}/domains`,
      JSON.stringify({ domain: fqdn })
    );
  },
  detachDomain(hostId: string, slug: string) {
    // T-02: host-api deletes the site's domain at /sites/:slug/domains.
    return req<{ ok: boolean }>(
      hostId,
      'DELETE',
      `/sites/${encodeURIComponent(slug)}/domains`
    );
  },
  /**
   * Stage 1: trigger the host-api's own self-update route. The host reads
   * /etc/ff-host/expected-commit (admin is expected to have rewritten that
   * file over SSH first — see lib/host-rollout.ts) and refuses to proceed
   * unless its HEAD matches. On success the host schedules its own
   * systemctl restart after the response flushes; callers should NOT block
   * on the restart itself — call `healthz(hostId)` in a short retry loop
   * afterwards if confirmation is needed.
   *
   * Tarball-extracted hosts (P1-4) respond with 409 `{error:'tarball_host'}`;
   * callers should treat that as "needs Resume provisioning", not a hard fail.
   */
  /** v0.0.76 — list snapshots for a slug. */
  listSnapshots(hostId: string, slug: string) {
    return req<{
      snapshots: Array<{ ts: string; size: number; created_at: string; path: string }>;
      retention: number;
    }>(hostId, 'GET', `/sites/${encodeURIComponent(slug)}/snapshots`);
  },
  /** v0.0.76 — create a tar.gz of /var/sites/<slug>/. Returns the new snapshot's metadata. */
  createSnapshot(hostId: string, slug: string) {
    return req<{
      ok: boolean;
      ts: string;
      size: number;
      created_at: string;
      pruned: string[];
      retention: number;
    }>(hostId, 'POST', `/sites/${encodeURIComponent(slug)}/snapshots`);
  },
  /** v0.0.76 — restore a snapshot, atomic-renaming the prior live tree to <slug>.prev/. */
  restoreSnapshot(hostId: string, slug: string, ts: string) {
    return req<{
      ok: boolean;
      restore: { slug: string; ts: string; promoted_from: string; preserved_prev: string | null };
      render: { ok: boolean; code?: number | null; stderr?: string };
    }>(
      hostId,
      'POST',
      `/sites/${encodeURIComponent(slug)}/snapshots/${encodeURIComponent(ts)}/restore`,
    );
  },
  selfUpdate(hostId: string) {
    return req<{
      ok: boolean;
      restarting?: boolean;
      head?: string;
      expected?: string;
      error?: string;
      detail?: string;
    }>(hostId, 'POST', '/self-update');
  },
  /** v0.0.111 — list recent visitor-analytics lines for a site. Newest first. */
  listVisits(hostId: string, slug: string, opts?: { limit?: number; beforeTs?: string }) {
    const qs = new URLSearchParams();
    if (opts?.limit) qs.set('limit', String(opts.limit));
    if (opts?.beforeTs) qs.set('beforeTs', opts.beforeTs);
    const tail = qs.toString() ? `?${qs.toString()}` : '';
    return req<{
      visits: Array<{
        ts: string;
        slug: string;
        visitor_id: string;
        ip_ua_hash: string;
        path: string;
        referer: string | null;
        ua: string;
      }>;
    }>(hostId, 'GET', `/sites/${encodeURIComponent(slug)}/_visits${tail}`);
  },
};
