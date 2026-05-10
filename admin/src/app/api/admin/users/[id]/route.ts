import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteCtx { params: Promise<{ id: string }> }

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { error: 'forbidden', detail: 'Only superadmins can delete admin users.' },
        { status: 403 },
      );
    }
    throw err;
  }
  const { id } = await ctx.params;
  const ip = clientIp(req) ?? null;

  if (id === uid) {
    return NextResponse.json({ error: 'cannot_delete_self' }, { status: 400 });
  }

  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, email: true, role: true },
  });
  if (!target) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  // Refuse to delete the last remaining admin — leaves the install locked out.
  const adminCount = await prisma.user.count({ where: { role: 'admin' } });
  if (target.role === 'admin' && adminCount <= 1) {
    return NextResponse.json({ error: 'last_admin' }, { status: 400 });
  }

  await prisma.user.delete({ where: { id } });
  await audit({
    actorUserId: uid,
    ip,
    action: 'user.remove',
    targetType: 'User',
    targetId: id,
    meta: { email: target.email, role: target.role },
  });

  return NextResponse.json({ ok: true });
}
