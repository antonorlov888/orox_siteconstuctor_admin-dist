import { requireUserId } from '@/lib/session';
import { prisma } from '@/lib/db';
import PasswordForm from './PasswordForm';

export const dynamic = 'force-dynamic';

export default async function PasswordSettingsPage() {
  const uid = await requireUserId();
  const user = await prisma.user.findUnique({
    where: { id: uid },
    select: { email: true },
  });
  return (
    <>
      <h1>Change password</h1>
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
