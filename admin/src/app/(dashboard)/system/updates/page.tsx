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
      <p className="dim small">
        The admin VM auto-polls GitHub every minute for new releases.
        Use this page to check the current and latest version, or to
        trigger an update on demand instead of waiting for the timer.
      </p>
      <UpdatesClient />
    </>
  );
}
