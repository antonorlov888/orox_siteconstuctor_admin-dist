import { redirect } from 'next/navigation';
import { requireUserId } from '@/lib/session';
import { getCurrentRole } from '@/lib/roles';
import { getLocaleBundle } from '@/lib/ui-locale';
import UpdatesClient from './UpdatesClient';

export const dynamic = 'force-dynamic';

export default async function UpdatesPage() {
  const uid = await requireUserId();
  const role = await getCurrentRole(uid);
  if (role !== 'superadmin') redirect('/dashboard');
  const { s } = await getLocaleBundle();

  return (
    <>
      <h1>{s.pages.systemUpdates}</h1>
      <p className="dim small">{s.pages.systemUpdatesDescription}</p>
      <UpdatesClient strings={s.pages} />
    </>
  );
}
