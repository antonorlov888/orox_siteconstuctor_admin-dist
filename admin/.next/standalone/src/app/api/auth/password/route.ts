import { NextResponse, type NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Must match admin/scripts/add-admin.ts + /api/admin/users + install.sh
// prompt so operators hit the same rule everywhere.
const BCRYPT_COST = 12;
const MIN_PASSWORD_LEN = 12;

const BodySchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(MIN_PASSWORD_LEN),
});

/**
 * v0.0.11 — PUT /api/auth/password
 *
 * Self-service password change. The authenticated user supplies their
 * current password + a new one; we verify, bcrypt-hash, update, audit.
 * Does NOT invalidate other sessions (Phase 2 — requires JWT-rotation
 * support in NextAuth).
 *
 * Does NOT remove SEED_ADMIN_PASSWORD from .env — install.sh's post-install
 * hint tells the operator to do that by hand. We could automate it later
 * but it's not security-critical (the password in .env is already bcrypt-
 * unreachable since seed-admin wrote the hash to Prisma).
 */
export async function PUT(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const ip = clientIp(req) ?? null;

  const body = await req.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const { current_password, new_password } = parsed.data;

  const user = await prisma.user.findUnique({
    where: { id: uid },
    select: { id: true, email: true, password_hash: true },
  });
  if (!user) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const ok = await bcrypt.compare(current_password, user.password_hash);
  if (!ok) {
    await audit({
      actorUserId: uid,
      ip,
      action: 'user.password_reset',
      targetType: 'User',
      targetId: uid,
      meta: { email: user.email, ok: false },
    });
    return NextResponse.json({ error: 'current_password_wrong' }, { status: 401 });
  }
  if (current_password === new_password) {
    return NextResponse.json(
      { error: 'new_password_must_differ' },
      { status: 400 },
    );
  }

  const hash = await bcrypt.hash(new_password, BCRYPT_COST);
  await prisma.user.update({
    where: { id: uid },
    data: { password_hash: hash, failed_attempts: 0, locked_until: null },
  });

  await audit({
    actorUserId: uid,
    ip,
    action: 'user.password_reset',
    targetType: 'User',
    targetId: uid,
    meta: { email: user.email, ok: true },
  });
  return NextResponse.json({ ok: true });
}
