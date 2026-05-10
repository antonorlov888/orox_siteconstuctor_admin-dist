import { prisma } from '@/lib/db';
import { getLocaleBundle } from '@/lib/ui-locale';
import { HOST_USABLE_WHERE } from '@/lib/host-filter';
import ImportForm from './ImportForm';

export const dynamic = 'force-dynamic';

export default async function ImportSitePage() {
  const hosts = await prisma.hostVM.findMany({
    where: HOST_USABLE_WHERE,
    select: { id: true, label: true, ip: true },
    orderBy: { label: 'asc' },
  });
  const { s } = await getLocaleBundle();
  return (
    <>
      <h1>{s.pages.sitesImport}</h1>
      <p className="dim small">
        Restore a site from a previously exported <code>.orxsite</code> file.
        The file is signed; admin verifies its license matches yours before
        deploying. Use this to migrate a site between hosts, restore a backup,
        or duplicate a known-good config to a new slug.
      </p>
      <ImportForm hosts={hosts} />
    </>
  );
}
