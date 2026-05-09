import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireUserId } from '@/lib/session';
import { getLicenseStatus } from '@/lib/license';

export const dynamic = 'force-dynamic';

/**
 * GET /api/system/license
 *
 * Returns the current license status plus live usage counts so the UI
 * can surface "3 / 5 hosts in use" etc. Only authenticated admins may
 * read this — the license key itself (JWT string) is NEVER returned.
 */
export async function GET() {
  const userId = await requireUserId().catch(() => null);
  if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const status = await getLicenseStatus();
  const [hostCount, userCount] = await Promise.all([
    prisma.hostVM.count(),
    prisma.user.count(),
  ]);

  if (status.kind === 'missing' || status.kind === 'invalid') {
    return NextResponse.json({
      kind: status.kind,
      reason: status.reason,
      usage: { hosts: hostCount, admin_users: userCount },
    });
  }

  const ent = status.entitlements;
  return NextResponse.json({
    kind: status.kind,
    entitlements: {
      license_id: ent.license_id,
      customer_name: ent.customer_name,
      max_hosts: ent.max_hosts,
      max_admin_users: ent.max_admin_users,
      features: ent.features,
      support_tier: ent.support_tier,
      issued_at: ent.issued_at.toISOString(),
      expires_at: ent.expires_at.toISOString(),
    },
    usage: { hosts: hostCount, admin_users: userCount },
    grace_ends_at: status.kind === 'grace' ? status.grace_ends_at.toISOString() : undefined,
  });
}
