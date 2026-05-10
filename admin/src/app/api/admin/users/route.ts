import { NextResponse, type NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { LicenseRequiredError, requireCapacity } from '@/lib/license';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Must match admin/scripts/add-admin.ts so CLI + UI agree on strength.
const BCRYPT_COST = 12;
const MIN_PASSWORD_LEN = 12;

// v0.0.127 — accept an optional `role` on user create. Defaults to 'admin'
// for back-compat with old clients. The /settings/users form lets a
// superadmin pick `admin` (full or grant-bound depending on acl_mode) or
// `operator` (always grant-bound). New superadmins can ONLY be created via
// the CLI (`scripts/add-admin.ts`) — UI is intentionally constrained to
// avoid a slip-up that promotes everyone.
const RoleSchema = z.enum(['admin', 'operator']);
const CreateSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(MIN_PASSWORD_LEN),
  role: RoleSchema.optional(),
});

export async function GET() {
  // v0.0.24 — gate the user-listing endpoint to superadmin. Re-audit caught
  // that any authenticated session (including operators) could enumerate all
  // users + their lockout state. Now superadmin-only across the board.
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { error: 'forbidden', detail: 'Only superadmins can list users.' },
        { status: 403 },
      );
    }
    throw err;
  }
  const users = await prisma.user.findMany({
    orderBy: { created_at: 'asc' },
    select: {
      id: true,
      email: true,
      role: true,
      created_at: true,
      locked_until: true,
      failed_attempts: true,
    },
  });
  return NextResponse.json({ users, currentUserId: uid });
}

export async function POST(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  // v0.0.14 — only superadmins can create / remove admin users.
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { error: 'forbidden', detail: 'Only superadmins can create admin users.' },
        { status: 403 },
      );
    }
    throw err;
  }
  const ip = clientIp(req) ?? null;

  const body = await req.json().catch(() => null);
  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const { email, password, role: roleInput } = parsed.data;
  const role = roleInput ?? 'admin';

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json({ error: 'email_in_use' }, { status: 409 });
  }

  // License gate — same policy as scripts/add-admin.ts. New-seat creation
  // blocked at cap; existing-user mutations are NOT gated so a customer
  // with an expired license can still rotate their own password.
  try {
    const count = await prisma.user.count();
    await requireCapacity('max_admin_users', count);
  } catch (err) {
    if (err instanceof LicenseRequiredError) {
      return NextResponse.json(
        { error: err.code, detail: err.message },
        { status: 402 },
      );
    }
    throw err;
  }

  const hash = await bcrypt.hash(password, BCRYPT_COST);
  const created = await prisma.user.create({
    data: { email, password_hash: hash, role },
    select: { id: true, email: true, role: true, created_at: true },
  });

  await audit({
    actorUserId: uid,
    ip,
    action: 'user.add',
    targetType: 'User',
    targetId: created.id,
    meta: { email: created.email, role: created.role },
  });

  return NextResponse.json({ user: created }, { status: 201 });
}
