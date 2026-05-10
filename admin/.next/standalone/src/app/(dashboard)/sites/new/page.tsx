import { prisma } from '@/lib/db';
import { hostClient } from '@/lib/host-client';
import { getLocaleBundle } from '@/lib/ui-locale';
import { HOST_USABLE_WHERE } from '@/lib/host-filter';
import NewSiteForm from './NewSiteForm';

export const dynamic = 'force-dynamic';

/**
 * v0.0.10 — derive a "this host has no sites yet" flag per active host so
 * the form can suggest a default slug ("home") without the operator having
 * to invent one. listSites is cheap (one JSON read on the host, tunnelled
 * over the warm SSH connection). Failure to reach a host doesn't break the
 * page — we just skip the hint for that host.
 */
async function computeIsEmpty(hostId: string): Promise<boolean> {
  try {
    const r = await hostClient.listSites(hostId);
    return (r.sites?.length ?? 0) === 0;
  } catch {
    return false;
  }
}

export default async function NewSitePage() {
  const hostRows = await prisma.hostVM.findMany({
    where: HOST_USABLE_WHERE,
    select: { id: true, label: true, ip: true },
    orderBy: { label: 'asc' },
  });
  // Parallelise the per-host "is empty?" probes.
  const emptyFlags = await Promise.all(hostRows.map((h) => computeIsEmpty(h.id)));
  const hosts = hostRows.map((h, i) => ({ ...h, isEmpty: emptyFlags[i] }));
  const { s } = await getLocaleBundle();
  return (
    <>
      <h1>{s.pages.sitesNew}</h1>
      <p className="dim small">
        Creates a minimal SiteConfig on the selected host. The host-api is
        reached over an SSH tunnel; no public-IP requests are made.
      </p>
      <NewSiteForm hosts={hosts} />
    </>
  );
}
