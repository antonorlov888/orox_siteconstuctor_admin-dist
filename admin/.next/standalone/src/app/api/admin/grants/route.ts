import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { requireSuperadmin } from '@/lib/grant-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * P1.11 — superadmin-only grant management.
 *
 *   GET  /api/admin/grants?user_id=...
 *        → { host_grants: [...], site_grants: [...] }
 *
 *   POST /api/admin/grants
 *        body: { user_id, host_id, slug? }    -- omit slug → host-wide grant
 *        → 201 + { granted: true } | 409 if already granted
 *
 *   DELETE /api/admin/grants
 *        body: { user_id, host_id, slug? }
 *        → 200 + { revoked: true }
 */

const GrantBody = z.object({
  user_id: z.string().min(1),
  host_id: z.string().min(1),
  slug: z.string().min(1).optional(),
});

// v0.x — file-local requireSuperadmin replaced with the shared
// implementation from @/lib/grant-guard, which separates 401 (no auth)
// from 403 (auth but not superadmin) instead of collapsing both to 403.

export async function GET(req: NextRequest) {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.deny;
  const userId = req.nextUrl.searchParams.get('user_id');
  if (!userId) return NextResponse.json({ error: 'user_id required' }, { status: 400 });
  const [host_grants, site_grants] = await Promise.all([
    prisma.userHostGrant.findMany({ where: { user_id: userId } }),
    prisma.userSiteGrant.findMany({ where: { user_id: userId } }),
  ]);
  return NextResponse.json({ host_grants, site_grants });
}

export async function POST(req: NextRequest) {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.deny;
  const actor = { userId: guard.userId };
  const ip = clientIp(req) ?? null;
  const body = await req.json().catch(() => null);
  const parsed = GrantBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_body', issues: parsed.error.issues }, { status: 400 });
  }
  const { user_id, host_id, slug } = parsed.data;
  // Sanity: target user + host must exist.
  const [user, host] = await Promise.all([
    prisma.user.findUnique({ where: { id: user_id }, select: { id: true, email: true, role: true } }),
    prisma.hostVM.findUnique({ where: { id: host_id }, select: { id: true, label: true } }),
  ]);
  if (!user) return NextResponse.json({ error: 'user_not_found' }, { status: 404 });
  if (!host) return NextResponse.json({ error: 'host_not_found' }, { status: 404 });

  try {
    if (slug) {
      await prisma.userSiteGrant.create({
        data: { user_id, host_id, slug, granted_by: actor.userId },
      });
    } else {
      await prisma.userHostGrant.create({
        data: { user_id, host_id, granted_by: actor.userId },
      });
    }
  } catch (e) {
    // Unique-constraint violation = already granted.
    return NextResponse.json({ error: 'already_granted' }, { status: 409 });
  }
  await audit({
    actorUserId: actor.userId,
    ip,
    action: 'rbac.grant',
    targetType: slug ? 'UserSiteGrant' : 'UserHostGrant',
    targetId: slug ? `${user_id}:${host_id}:${slug}` : `${user_id}:${host_id}`,
    meta: { granted_to_email: user.email, host_label: host.label, slug: slug ?? null },
  });
  return NextResponse.json({ granted: true }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.deny;
  const actor = { userId: guard.userId };
  const ip = clientIp(req) ?? null;
  const body = await req.json().catch(() => null);
  const parsed = GrantBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  const { user_id, host_id, slug } = parsed.data;
  if (slug) {
    await prisma.userSiteGrant.deleteMany({ where: { user_id, host_id, slug } });
  } else {
    await prisma.userHostGrant.deleteMany({ where: { user_id, host_id } });
  }
  await audit({
    actorUserId: actor.userId,
    ip,
    action: 'rbac.revoke',
    targetType: slug ? 'UserSiteGrant' : 'UserHostGrant',
    targetId: slug ? `${user_id}:${host_id}:${slug}` : `${user_id}:${host_id}`,
    meta: { user_id, host_id, slug: slug ?? null },
  });
  return NextResponse.json({ revoked: true });
}
