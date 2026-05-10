import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteCtx { params: Promise<{ id: string }> }

/**
 * v0.0.51 — POST /api/admin/users/:id/reset-2fa
 *
 * Emergency 2FA reset. Wipes the TwoFactorSetting row for a user who has
 * lost their authenticator device AND their recovery codes. The user can
 * then log in with email + password alone and re-enroll on a fresh device.
 *
 * Use sparingly. Every reset is audited (`user.reset_2fa`) and the actor
 * superadmin's id is on the row. The reset itself does NOT change the
 * password — operator should rotate it via the user-detail page if there's
 * any reason to suspect the lost device was compromised.
 */
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { error: 'forbidden', detail: 'Only superadmins can reset another user\'s 2FA.' },
        { status: 403 },
      );
    }
    throw err;
  }
  const { id } = await ctx.params;
  const ip = clientIp(req) ?? null;

  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, email: true, role: true },
  });
  if (!target) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const existing = await prisma.twoFactorSetting.findUnique({
    where: { user_id: id },
    select: { mode: true, enabled: true },
  });
  if (!existing) {
    return NextResponse.json(
      { ok: true, was_enrolled: false, detail: 'User had no 2FA configured. No-op.' },
    );
  }

  await prisma.twoFactorSetting.delete({ where: { user_id: id } });
  // Also drop any open email challenges so they can't be used post-reset.
  await prisma.twoFactorChallenge.updateMany({
    where: { user_id: id, consumed_at: null },
    data: { consumed_at: new Date() },
  });

  await audit({
    actorUserId: uid,
    ip,
    action: 'user.reset_2fa',
    targetType: 'User',
    targetId: id,
    meta: {
      target_email: target.email,
      target_role: target.role,
      was_mode: existing.mode,
      was_enabled: existing.enabled,
    },
  });

  return NextResponse.json({
    ok: true,
    was_enrolled: existing.enabled,
    was_mode: existing.mode,
  });
}
