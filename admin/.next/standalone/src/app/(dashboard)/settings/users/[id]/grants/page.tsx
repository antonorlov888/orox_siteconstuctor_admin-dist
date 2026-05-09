import { notFound, redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requireUserId } from '@/lib/session';
import { getCurrentRole } from '@/lib/roles';
import { getLocaleBundle } from '@/lib/ui-locale';
import GrantsClient from './GrantsClient';

export const dynamic = 'force-dynamic';

interface Params {
  id: string;
}

export default async function UserGrantsPage({ params }: { params: Promise<Params> }) {
  const myUid = await requireUserId();
  const myRole = await getCurrentRole(myUid);
  if (myRole !== 'superadmin') redirect('/dashboard');

  const { id } = await params;
  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, email: true, role: true, acl_mode: true },
  });
  if (!target) notFound();

  // Hosts catalogue + active grants for this user.
  const [hosts, hostGrants, siteGrants] = await Promise.all([
    prisma.hostVM.findMany({
      orderBy: { label: 'asc' },
      select: { id: true, label: true, ip: true },
    }),
    prisma.userHostGrant.findMany({
      where: { user_id: id },
      select: { host_id: true, granted_at: true },
    }),
    prisma.userSiteGrant.findMany({
      where: { user_id: id },
      select: { host_id: true, slug: true, granted_at: true },
    }),
  ]);

  const { s } = await getLocaleBundle();
  return (
    <>
      <h1>{s.pages.grants} — {target.email}</h1>
      <p className="dim small">
        Role: <strong>{target.role}</strong>
        {target.role === 'admin' ? ` · ACL mode: ${target.acl_mode}` : ''}.
        Superadmins always have full access.{' '}
        <strong>Operators</strong> only see hosts/sites in the grants below.{' '}
        <strong>Admins</strong> in <code>strict</code> mode behave like operators
        (only granted hosts/sites visible). Admins in <code>legacy_full</code> mode
        bypass these grants entirely (back-compat for users who pre-date v0.0.67).
      </p>
      <GrantsClient
        userId={target.id}
        userEmail={target.email}
        userRole={target.role}
        aclMode={target.acl_mode}
        hosts={hosts}
        hostGrants={hostGrants.map((g) => ({ host_id: g.host_id, granted_at: g.granted_at.toISOString() }))}
        siteGrants={siteGrants.map((g) => ({
          host_id: g.host_id,
          slug: g.slug,
          granted_at: g.granted_at.toISOString(),
        }))}
      />
    </>
  );
}
