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
   */
  deleteSite(hostId: string, slug: string) {
    return req<{ ok: boolean }>(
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
};
