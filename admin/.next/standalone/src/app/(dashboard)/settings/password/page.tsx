import { requireUserId } from '@/lib/session';
import { prisma } from '@/lib/db';
import { getLocaleBundle } from '@/lib/ui-locale';
import PasswordForm from './PasswordForm';

export const dynamic = 'force-dynamic';

export default async function PasswordSettingsPage() {
  const uid = await requireUserId();
  const user = await prisma.user.findUnique({
    where: { id: uid },
    select: { email: true },
  });
  const { s } = await getLocaleBundle();
  return (
    <>
      <h1>{s.pages.settingsPassword}</h1>
      <p className="dim small">
        Signed in as{' '}
        <code className="mono">{user?.email ?? 'unknown'}</code>. This only
        changes your password — other signed-in sessions stay valid until
        they expire naturally.
      </p>
      <PasswordForm />
    </>
  );
}
