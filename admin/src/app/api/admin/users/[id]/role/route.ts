import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteCtx { params: Promise<{ id: string }> }

/**
 * v0.0.127 — change a user's role.
 *
 * Allowed transitions (superadmin actor only):
 *   admin     ↔ operator        (free; both are non-superadmin roles)
 *   superadmin → admin/operator (only if at least one OTHER superadmin
 *                                exists — protects against locking the
 *                                whole admin out of /settings/users)
 *
 * Promotion to `superadmin` from the UI is intentionally NOT allowed —
 * use `scripts/add-admin.ts` from the VM shell. The CLI path forces an
 * intentional, audited side-channel for granting full power.
 *
 * Audited as `user.role.changed`.
 */
const ASSIGNABLE_ROLES = ['admin', 'operator'] as const;
const Body = z.object({
  role: z.enum(ASSIGNABLE_ROLES),
});

export async function PUT(req: NextRequest, ctx: RouteCtx) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }
    throw err;
  }

  const { id } = await ctx.params;
  const ip = clientIp(req) ?? null;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const target = await prisma.user.findUnique({
    where: { id },
    select: { email: true, role: true },
  });
  if (!target) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  // Demoting a superadmin: require at least one OTHER superadmin so the
  // last-superadmin-standing can never be locked out. (The body schema only
  // accepts 'admin'|'operator', so any change FROM superadmin is a demote.)
  if (target.role === 'superadmin') {
    const others = await prisma.user.count({
      where: { role: 'superadmin', NOT: { id } },
    });
    if (others === 0) {
      return NextResponse.json(
        {
          error: 'last_superadmin',
          detail: 'Cannot demote the last superadmin. Promote another user via scripts/add-admin.ts first.',
        },
        { status: 400 },
      );
    }
  }

  if (target.role === parsed.data.role) {
    return NextResponse.json({ ok: true, unchanged: true });
  }

  await prisma.user.update({
    where: { id },
    data: { role: parsed.data.role },
  });

  await audit({
    actorUserId: uid,
    ip,
    action: 'user.role.changed',
    targetType: 'User',
    targetId: id,
    meta: { email: target.email, from: target.role, to: parsed.data.role },
  });

  return NextResponse.json({ ok: true, role: parsed.data.role });
}
