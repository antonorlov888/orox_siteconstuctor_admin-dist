import { prisma } from '@/lib/db';
import { getLocaleBundle } from '@/lib/ui-locale';
import NewDomainForm from './NewDomainForm';

export const dynamic = 'force-dynamic';

export default async function NewDomainPage() {
  const { s } = await getLocaleBundle();
  const hosts = await prisma.hostVM.findMany({
    where: { status: 'active' },
    select: { id: true, label: true, ip: true },
    orderBy: { label: 'asc' },
  });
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
