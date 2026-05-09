/**
 * P1.11 enforcement layer (v0.0.24).
 *
 * The grants library at lib/grants.ts has existed since v0.0.21 but was
 * never called from any route handler — re-audit caught this. v0.0.24 adds
 * a single helper every protected route uses on the very first line:
 *
 *   const guard = await requireSiteAccess(host_id, slug);
 *   if (!guard.ok) return guard.deny;
 *
 * The helpers return a NextResponse on denial so callers can short-circuit
 * without re-implementing 401/403 shaping. Roles:
 *   superadmin / admin → full bypass (existing back-compat).
 *   operator           → must have UserHostGrant or UserSiteGrant.
 *
 * One actor lookup per route call, cached implicitly by Prisma's connection
 * pool. The previous "lib exists, no route enforces" gap is closed.
 */
import { NextResponse } from 'next/server';
import { prisma } from './db';
import { requireUserId } from './session';
import { canAccessHost, canAccessSite, type Role, type AclMode } from './grants';

/**
 * v0.0.34 — fleet-wide read-only freeze. Set FF_FREEZE=1 in admin/.env
 * during incident response: every state-changing route returns 503 with
 * `{ error: 'frozen' }`. Read-only GETs continue to serve so investigators
 * can keep reading audit. Recovery: unset FF_FREEZE, restart admin.
 *
 * Scope note: this is a CUSTOMER-side switch. Vendor (NexaXT) cannot
 * remotely freeze a customer deployment.
 */
export function isFrozen(): boolean {
  return process.env.FF_FREEZE === '1';
}

/**
 * v0.0.34 — guard every state-changing handler with this BEFORE actor
 * checks. Returns a 503 deny when FF_FREEZE=1, otherwise null.
 *
 *   if (const f = freezeDeny(); f) return f;
 */
export function freezeDeny(): NextResponse | null {
  if (!isFrozen()) return null;
  return NextResponse.json(
    {
      error: 'frozen',
      message:
        'This admin is in read-only freeze mode (FF_FREEZE=1). State-changing operations refused.',
    },
    { status: 503, headers: { 'retry-after': '60' } },
  );
}

export interface GuardOk {
  ok: true;
  userId: string;
  role: Role;
}
export interface GuardDeny {
  ok: false;
  deny: NextResponse;
}
export type Guard = GuardOk | GuardDeny;

async function getActor(): Promise<{ userId: string; role: Role; aclMode: AclMode } | null> {
  const userId = await requireUserId().catch(() => null);
  if (!userId) return null;
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, acl_mode: true },
  });
  if (!u) return null;
  // Coerce to the Role union — anything outside falls back to 'operator'
  // (zero grants ⇒ deny everything by default).
  const role = (u.role === 'superadmin' || u.role === 'admin' ? u.role : 'operator') as Role;
  // v0.0.67 — only `admin` reads acl_mode; superadmin always bypasses,
  // operator is always strict. Default to 'legacy_full' on bad/missing data
  // to avoid lockout, the migration sets all existing rows to legacy_full.
  const aclMode: AclMode = u.acl_mode === 'strict' ? 'strict' : 'legacy_full';
  return { userId, role, aclMode };
}

/** Require the actor to be authenticated. Returns 401 deny on failure. */
export async function requireActor(): Promise<Guard> {
  const actor = await getActor();
  if (!actor) {
    return { ok: false, deny: NextResponse.json({ error: 'unauthorized' }, { status: 401 }) };
  }
  return { ok: true, userId: actor.userId, role: actor.role };
}

/** Require the actor to be able to act on the given host_id. */
export async function requireHostAccess(hostId: string): Promise<Guard> {
  const actor = await getActor();
  if (!actor) {
    return { ok: false, deny: NextResponse.json({ error: 'unauthorized' }, { status: 401 }) };
  }
  const allowed = await canAccessHost(
    { userId: actor.userId, role: actor.role, aclMode: actor.aclMode },
    hostId,
  );
  if (!allowed) {
    return { ok: false, deny: NextResponse.json({ error: 'forbidden' }, { status: 403 }) };
  }
  return { ok: true, userId: actor.userId, role: actor.role };
}

/** Require the actor to be able to act on the given (host_id, slug) site. */
export async function requireSiteAccess(hostId: string, slug: string): Promise<Guard> {
  const actor = await getActor();
  if (!actor) {
    return { ok: false, deny: NextResponse.json({ error: 'unauthorized' }, { status: 401 }) };
  }
  const allowed = await canAccessSite(
    { userId: actor.userId, role: actor.role, aclMode: actor.aclMode },
    hostId,
    slug,
  );
  if (!allowed) {
    return { ok: false, deny: NextResponse.json({ error: 'forbidden' }, { status: 403 }) };
  }
  return { ok: true, userId: actor.userId, role: actor.role };
}

/** Superadmin-only routes (user CRUD, grants management, branding). */
export async function requireSuperadmin(): Promise<Guard> {
  const actor = await getActor();
  if (!actor) {
    return { ok: false, deny: NextResponse.json({ error: 'unauthorized' }, { status: 401 }) };
  }
  if (actor.role !== 'superadmin') {
    return { ok: false, deny: NextResponse.json({ error: 'forbidden' }, { status: 403 }) };
  }
  return { ok: true, userId: actor.userId, role: actor.role };
}
