/**
 * v0.0.14 — lightweight RBAC: two roles, 'superadmin' and 'admin'.
 *
 *   superadmin can: manage other users, edit branding, change install-wide
 *                   settings.
 *   admin can:     everything else — hosts, sites, domains, audit read,
 *                  own password, own 2FA.
 *
 * First-created user is promoted to superadmin (by seed-admin.ts + the
 * 20260425_v0_0_14_branding_role migration as a safety net for upgrades).
 *
 * Sprint C will generalise to per-site grants + named roles; this file
 * exists to keep the naming consistent when that refactor lands.
 */

import { prisma } from './db';
import { requireUserId } from './session';

export type Role = 'superadmin' | 'admin';

export class ForbiddenError extends Error {
  constructor(message = 'forbidden') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

/**
 * Resolve the calling user's role. Throws if not authenticated.
 * Does NOT call requireUserId on its own — the caller is expected to
 * have already done the auth check (so this function can short-circuit
 * to the error handling pattern the route already uses).
 */
export async function getCurrentRole(uid: string): Promise<Role> {
  const user = await prisma.user.findUnique({
    where: { id: uid },
    select: { role: true },
  });
  return user?.role === 'superadmin' ? 'superadmin' : 'admin';
}

/**
 * Throw ForbiddenError unless the current user is a superadmin.
 * Usage:
 *   const uid = await requireUserId().catch(() => null);
 *   if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
 *   try { await requireSuperadmin(uid); }
 *   catch (err) {
 *     if (err instanceof ForbiddenError) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
 *     throw err;
 *   }
 */
export async function requireSuperadmin(uid: string): Promise<void> {
  const role = await getCurrentRole(uid);
  if (role !== 'superadmin') {
    throw new ForbiddenError(`role=${role} cannot perform superadmin action`);
  }
}

/**
 * For Server Components: convenience combo of "am I signed in?" + "am I
 * superadmin?", returning a boolean instead of throwing. Returns false if
 * unauthenticated (callers typically don't care why — they just hide the
 * admin-only UI element).
 */
export async function isSuperadmin(): Promise<boolean> {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return false;
  try {
    await requireSuperadmin(uid);
    return true;
  } catch {
    return false;
  }
}
