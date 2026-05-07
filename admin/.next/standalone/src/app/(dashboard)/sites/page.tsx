import Link from 'next/link';
import { prisma } from '@/lib/db';
import { hostClient, HostApiError } from '@/lib/host-client';
import { buildSitePublicUrl } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

interface Row {
  hostId: string;
  hostLabel: string;
  slug: string;
  version: number | null;
  updatedAt: string | null;
  /** v0.4.1 — public URL for the "View live ↗" button. Null when the
   *  listSites call errored, in which case we don't render the button. */
  publicUrl: string | null;
  error?: string;
}

export default async function SitesListPage() {
  const hosts = await prisma.hostVM.findMany({
    where: { status: 'active' },
    select: { id: true, label: true, ip: true },
  });

  // v0.4.1 — prefetch every domain attached to any active host in one query
  // so we can resolve `publicUrl` per row without N+1 round-trips. The
  // Domain table is small (one row per attached domain), so pulling the
  // lot is cheap. `orderBy: created_at asc` matches the per-site page's
  // tie-break when a site has >1 domain attached.
  const hostIds = hosts.map((h) => h.id);
  const domains = hostIds.length > 0
    ? await prisma.domain.findMany({
        where: { host_id: { in: hostIds } },
        orderBy: { created_at: 'asc' },
        select: { host_id: true, slug: true, fqdn: true, tls: true },
      })
    : [];
  const domainByKey = new Map<string, { fqdn: string; tls: boolean }>();
  for (const d of domains) {
    const key = `${d.host_id}:${d.slug}`;
    // First-write-wins keeps the oldest domain (asc order) as canonical,
    // matching resolveSitePublicUrl's tie-break.
    if (!domainByKey.has(key)) domainByKey.set(key, { fqdn: d.fqdn, tls: d.tls });
  }

  const rows: Row[] = [];
  await Promise.all(
    hosts.map(async (h) => {
      try {
        const res = await hostClient.listSites(h.id);
        for (const s of res.sites) {
          const domain = domainByKey.get(`${h.id}:${s.slug}`) ?? null;
          rows.push({
            hostId: h.id,
            hostLabel: h.label,
            slug: s.slug,
            version: s.version,
            updatedAt: s.updated_at,
            publicUrl: buildSitePublicUrl({ id: h.id, ip: h.ip }, s.slug, domain),
          });
        }
      } catch (err) {
        rows.push({
          hostId: h.id,
          hostLabel: h.label,
          slug: '—',
          version: null,
          updatedAt: null,
          publicUrl: null,
          error: err instanceof HostApiError
            ? `host-api ${err.status}: ${err.endpoint}`
            : (err as Error).message,
        });
      }
    })
  );

  return (
    <>
      <div className="row">
        <h1 style={{ margin: 0 }}>Sites</h1>
        <div className="spacer" />
        <Link className="btn secondary" href="/sites/import">Import .orxsite</Link>
        <Link className="btn" href="/sites/new">New site</Link>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        {rows.length === 0 ? (
          <p className="dim">
            No sites yet. You need at least one <Link href="/hosts">active host</Link>, then create a site.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Host</th>
                <th>Slug</th>
                <th>Version</th>
                <th>Updated</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>{r.hostLabel}</td>
                  <td className="mono">{r.slug}</td>
                  <td className="mono">{r.version ?? '—'}</td>
                  <td className="mono small">{r.updatedAt ?? (r.error ?? '—')}</td>
                  <td>
                    {r.error ? (
                      <span className="error small">{r.error}</span>
                    ) : (
                      <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                        <Link className="btn small secondary" href={`/sites/${r.hostId}/${encodeURIComponent(r.slug)}`}>Edit</Link>
                        {/* v0.4.1 — per-card "View live ↗" matches the button
                            already on the per-site editor header. Opens the
                            public URL in a new tab; resolver prefers an
                            attached domain over the IP fallback. */}
                        {r.publicUrl && (
                          <a
                            className="btn small secondary"
                            href={r.publicUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Open the published site in a new tab: ${r.publicUrl}`}
                          >
                            View live ↗
                          </a>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
