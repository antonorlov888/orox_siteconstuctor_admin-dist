import { prisma } from '@/lib/db';
import ImportForm from './ImportForm';

export const dynamic = 'force-dynamic';

export default async function ImportSitePage() {
  const hosts = await prisma.hostVM.findMany({
    where: { status: 'active' },
    select: { id: true, label: true, ip: true },
    orderBy: { label: 'asc' },
  });
  return (
    <>
      <h1>Import site (.orxsite)</h1>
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
