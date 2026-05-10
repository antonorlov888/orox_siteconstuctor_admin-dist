import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requireUserId } from '@/lib/session';
import { getLicenseStatus } from '@/lib/license';
import { getLocaleBundle } from '@/lib/ui-locale';
import { getCurrentRole } from '@/lib/roles';
import UsersClient from './UsersClient';

export const dynamic = 'force-dynamic';

export default async function UsersPage() {
  const uid = await requireUserId();
  const role = await getCurrentRole(uid);
  if (role !== 'superadmin') {
    // Non-superadmins have no business on this page — kick back to dashboard.
    // The sidebar link is already hidden for them, so this is just a belt-
    // and-braces check against someone typing the URL directly.
    redirect('/dashboard');
  }
  const users = await prisma.user.findMany({
    orderBy: { created_at: 'asc' },
    select: {
      id: true,
      email: true,
      role: true,
      created_at: true,
      locked_until: true,
    },
  });
  const license = await getLicenseStatus();
  const cap =
    license.kind === 'active' || license.kind === 'grace' || license.kind === 'expired'
      ? license.entitlements.max_admin_users
      : null;
  const { s } = await getLocaleBundle();

  return (
    <>
      <h1>{s.users.title}</h1>
      <p className="dim small">{s.users.subtitle}</p>
      <UsersClient
        initialUsers={users.map((u) => ({
          id: u.id,
          email: u.email,
          role: u.role,
          created_at: u.created_at.toISOString(),
          locked: u.locked_until !== null && u.locked_until > new Date(),
        }))}
        currentUserId={uid}
        maxAdminUsers={cap}
        licenseKind={license.kind}
        strings={s.users}
        pageStrings={{
          confirmCancel: s.pages.confirmCancel,
          confirmResetTwofaBtn: s.pages.confirmResetTwofaBtn,
          confirmResetTwofaTitleTpl: s.pages.confirmResetTwofaTitleTpl,
          confirmResetTwofaBody: s.pages.confirmResetTwofaBody,
          confirmResetTwofaConfirm: s.pages.confirmResetTwofaConfirm,
          confirmDeleteUserBody: s.pages.confirmDeleteUserBody,
        }}
      />
    </>
  );
}
