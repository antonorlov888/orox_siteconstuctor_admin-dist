import Link from 'next/link';
import { prisma } from '@/lib/db';
import { hostClient, HostApiError } from '@/lib/host-client';
import { buildSitePublicUrl } from '@/lib/site-url';
import { getLocaleBundle } from '@/lib/ui-locale';
import { HOST_USABLE_WHERE } from '@/lib/host-filter';
import BulkActions from './BulkActions';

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
  const { s: t } = await getLocaleBundle();
  const hosts = await prisma.hostVM.findMany({
    where: HOST_USABLE_WHERE,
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
        <h1 style={{ margin: 0 }}>{t.pages.sitesList}</h1>
        <div className="spacer" />
        <Link className="btn secondary" href="/sites/import">{t.pages.sitesImport}</Link>
        <Link className="btn" href="/sites/new">{t.pages.sitesNew}</Link>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        {rows.length === 0 ? (
          <p className="dim">
            No sites yet. You need at least one <Link href="/hosts">active host</Link>, then create a site.
          </p>
        ) : (
          <BulkActions rows={rows} />
        )}
      </div>
    </>
  );
}
