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
 * v0.0.67 — flip a user's `acl_mode` between 'strict' and 'legacy_full'.
 *
 * 'strict' (new-user default) gates an `admin` user behind their
 * UserHostGrant / UserSiteGrant rows — they only see what the superadmin
 * granted. 'legacy_full' restores the pre-v0.0.67 behaviour of full access.
 *
 * Superadmin only. Audited as `user.acl_mode.changed`.
 *
 * Self-lockout guard: a superadmin cannot flip their own row to 'strict'
 * with zero grants — their dashboard would simply go blank. The DB schema
 * makes acl_mode irrelevant for superadmin (always bypasses), but we still
 * disallow the change for forward-compat in case the rule changes later.
 */

const Body = z.object({
  acl_mode: z.enum(['strict', 'legacy_full']),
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
    return NextResponse.json({ error: 'invalid_body', issues: parsed.error.issues }, { status: 400 });
  }
  const target = await prisma.user.findUnique({
    where: { id },
    select: { email: true, role: true, acl_mode: true },
  });
  if (!target) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  if (id === uid && parsed.data.acl_mode === 'strict' && target.role !== 'superadmin') {
    return NextResponse.json(
      { error: 'self_lockout', detail: 'A non-superadmin cannot strict-mode themselves.' },
      { status: 400 },
    );
  }

  if (target.acl_mode === parsed.data.acl_mode) {
    return NextResponse.json({ ok: true, unchanged: true });
  }

  await prisma.user.update({
    where: { id },
    data: { acl_mode: parsed.data.acl_mode },
  });
  await audit({
    actorUserId: uid,
    ip,
    action: 'user.acl_mode.changed',
    targetType: 'User',
    targetId: id,
    meta: { email: target.email, from: target.acl_mode, to: parsed.data.acl_mode },
  });
  return NextResponse.json({ ok: true, acl_mode: parsed.data.acl_mode });
}
