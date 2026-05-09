import { prisma } from '@/lib/db';
import { hostClient, HostApiError } from '@/lib/host-client';
import { getLocaleBundle } from '@/lib/ui-locale';
import { HOST_USABLE_WHERE } from '@/lib/host-filter';
import NewDomainForm from './NewDomainForm';

export const dynamic = 'force-dynamic';

export default async function NewDomainPage() {
  const { s } = await getLocaleBundle();
  const hostRows = await prisma.hostVM.findMany({
    where: HOST_USABLE_WHERE,
    select: { id: true, label: true, ip: true },
    orderBy: { label: 'asc' },
  });
  // iter-3 B12: prefetch the slug catalogue for each host so the form
  // shows a dropdown instead of asking the operator to retype the slug
  // they already deployed. listSites failures (e.g. host briefly down)
  // degrade gracefully — that host still appears in the host picker
  // but its slug list is empty + the form falls back to free-text.
  const slugsByHost: Record<string, string[]> = {};
  await Promise.all(
    hostRows.map(async (h) => {
      try {
        const r = await hostClient.listSites(h.id);
        slugsByHost[h.id] = r.sites.map((x) => x.slug).sort();
      } catch (err) {
        slugsByHost[h.id] = [];
        if (!(err instanceof HostApiError)) {
          // Non-API errors are surprising — log them but don't surface.
          console.error(`[domains/new] listSites(${h.id}) failed:`, err);
        }
      }
    }),
  );
  const hosts = hostRows.map((h) => ({ ...h, slugs: slugsByHost[h.id] ?? [] }));
  return (
    <>
      <h1>{s.pages.domainsAttach}</h1>
      <p className="dim small">
        Admin runs a DNS preflight against 1.1.1.1 and 8.8.8.8 first. We only call the host to issue a
        Let&apos;s Encrypt certificate if both resolvers already return the host&apos;s IP for this FQDN.
      </p>
      <NewDomainForm hosts={hosts} />
    </>
  );
}
