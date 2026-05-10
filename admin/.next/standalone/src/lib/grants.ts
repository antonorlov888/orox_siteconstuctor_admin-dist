/**
 * P1.11 (v0.0.21) — RBAC grant helpers.
 *
 * Roles:
 *   superadmin — full access, plus the only role that can grant/revoke
 *                grants and create users. Bypasses all grant checks.
 *   admin      — gated by `acl_mode`:
 *                  'legacy_full' (back-compat) — bypasses all grant checks
 *                                                like the previous behaviour
 *                  'strict' (v0.0.67 default for new users) — gated by
 *                                                UserHostGrant / UserSiteGrant
 *                                                same as 'operator'.
 *   operator   — always gated by UserHostGrant / UserSiteGrant.
 *                Zero grants = zero access.
 *
 * The check API is positive ("can this user touch X?"), not throwing —
 * callers decide whether to 403 or filter the result set silently.
 */
import { prisma } from './db';
import { ForbiddenError } from './roles';

export type Role = 'superadmin' | 'admin' | 'operator';
export type AclMode = 'strict' | 'legacy_full';

export interface ActorContext {
  userId: string;
  role: Role;
  /** v0.0.67 — present when role is 'admin'. Ignored for superadmin/operator. */
  aclMode?: AclMode;
}

/** Bypass-anything check.
 *  - superadmin always bypasses.
 *  - admin bypasses ONLY when their acl_mode is 'legacy_full'.
 *  - operator never bypasses.
 */
export function isFullAccess(role: Role, aclMode?: AclMode): boolean {
  if (role === 'superadmin') return true;
  if (role === 'admin') return (aclMode ?? 'legacy_full') === 'legacy_full';
  return false;
}

function actorBypasses(actor: ActorContext): boolean {
  return isFullAccess(actor.role, actor.aclMode);
}

/** v0.0.67 — load `{role, acl_mode}` for the given userId. Use this in API
 *  routes that already have a userId from `requireUserId()` and need an
 *  ActorContext for the grant helpers. */
export async function loadActor(userId: string): Promise<ActorContext> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, acl_mode: true },
  });
  if (!u) throw new ForbiddenError('user not found');
  return {
    userId,
    role: (u.role as Role) ?? 'admin',
    aclMode: (u.acl_mode as AclMode) ?? 'legacy_full',
  };
}

/** v0.0.67 — throwing variant. Use at the top of mutation routes. */
export async function assertHostAccess(actor: ActorContext, hostId: string): Promise<void> {
  if (!(await canAccessHost(actor, hostId))) {
    throw new ForbiddenError('host access denied');
  }
}
export async function assertSiteAccess(
  actor: ActorContext,
  hostId: string,
  slug: string,
): Promise<void> {
  if (!(await canAccessSite(actor, hostId, slug))) {
    throw new ForbiddenError('site access denied');
  }
}

/**
 * Can the user act on this host? True if full-access OR there is a
 * UserHostGrant on this host_id. Per-site grants are separate (see
 * canAccessSite); a user with only site grants on a host cannot manage the
 * host itself but can still touch their granted sites.
 */
export async function canAccessHost(actor: ActorContext, hostId: string): Promise<boolean> {
  if (actorBypasses(actor)) return true;
  const row = await prisma.userHostGrant.findUnique({
    where: { user_id_host_id: { user_id: actor.userId, host_id: hostId } },
    select: { user_id: true },
  });
  return !!row;
}

/**
 * Can the user act on this specific site? True if full-access OR they have
 * a UserHostGrant on the host (host-wide grant covers all sites on that
 * host) OR they have a per-site grant on (host_id, slug).
 */
export async function canAccessSite(
  actor: ActorContext,
  hostId: string,
  slug: string,
): Promise<boolean> {
  if (actorBypasses(actor)) return true;
  const [host, site] = await Promise.all([
    prisma.userHostGrant.findUnique({
      where: { user_id_host_id: { user_id: actor.userId, host_id: hostId } },
      select: { user_id: true },
    }),
    prisma.userSiteGrant.findUnique({
      where: {
        user_id_host_id_slug: {
          user_id: actor.userId,
          host_id: hostId,
          slug,
        },
      },
      select: { user_id: true },
    }),
  ]);
  return !!(host || site);
}

/**
 * List the host IDs an operator can see. For full-access roles, returns
 * `null` to signal "no filter" (caller should not filter the host list).
 */
export async function visibleHostIds(actor: ActorContext): Promise<string[] | null> {
  if (actorBypasses(actor)) return null;
  // Union of UserHostGrant.host_id and UserSiteGrant.host_id (per-site
  // grant implies the operator should at least *see* that host in the UI).
  const [hostGrants, siteGrants] = await Promise.all([
    prisma.userHostGrant.findMany({
      where: { user_id: actor.userId },
      select: { host_id: true },
    }),
    prisma.userSiteGrant.findMany({
      where: { user_id: actor.userId },
      select: { host_id: true },
      distinct: ['host_id'],
    }),
  ]);
  const ids = new Set<string>();
  for (const g of hostGrants) ids.add(g.host_id);
  for (const g of siteGrants) ids.add(g.host_id);
  return [...ids];
}

/**
 * For a given host, list the slugs an operator may touch. Returns:
 *   - `null` for full-access roles (no filter).
 *   - `'*'`  for an operator with a UserHostGrant on this host (any slug).
 *   - `string[]` of slugs from per-site grants when there's no host-wide grant.
 *   - `[]` (empty) if the operator has no grants on this host.
 */
export async function visibleSitesOnHost(
  actor: ActorContext,
  hostId: string,
): Promise<null | '*' | string[]> {
  if (actorBypasses(actor)) return null;
  const hostGrant = await prisma.userHostGrant.findUnique({
    where: { user_id_host_id: { user_id: actor.userId, host_id: hostId } },
    select: { user_id: true },
  });
  if (hostGrant) return '*';
  const siteGrants = await prisma.userSiteGrant.findMany({
    where: { user_id: actor.userId, host_id: hostId },
    select: { slug: true },
  });
  return siteGrants.map((g) => g.slug);
}
