/**
 * v0.0.37 — SCIM 2.0 server. Auditor's #3.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Customer's IdP (Okta, Azure AD, Ping) pushes joiner/mover/leaver
 *   events to /api/scim/v2/Users and /Groups. The vendor (NexaXT) ships
 *   the endpoints; the customer's IdP team registers the SCIM target
 *   in their IdP console and sets a bearer that admin/.env knows
 *   (FF_SCIM_BEARER).
 *
 * Coverage: minimal RFC 7644 subset:
 *   GET    /Users               (filter by userName eq, attributes)
 *   GET    /Users/<id>
 *   POST   /Users               (joiner — creates User row)
 *   PUT    /Users/<id>          (mover — full replace)
 *   PATCH  /Users/<id>          (mover — RFC 6902-style; we accept
 *                                 op:replace on simple fields)
 *   DELETE /Users/<id>          (leaver — soft-delete via scim_active=false)
 *   GET    /ServiceProviderConfig
 *   GET    /Schemas
 *   GET    /ResourceTypes
 *
 * Group provisioning is documented but not auto-enrolled. Operators
 * map IdP groups → role via the existing IdpConfig.group_role_map.
 */

import { prisma } from './db';
import bcrypt from 'bcryptjs';
import { randomBytes, timingSafeEqual } from 'node:crypto';

export const SCIM_BASE_PATH = '/api/scim/v2';

export interface ScimUser {
  schemas: string[];
  id: string;
  externalId?: string;
  userName: string;
  displayName?: string;
  active: boolean;
  emails?: { value: string; primary?: boolean }[];
  meta?: {
    resourceType: 'User';
    created?: string;
    lastModified?: string;
    location?: string;
  };
}

/** Verify the SCIM bearer token (operator-set in admin/.env). */
export function verifyScimAuth(req: Request): boolean {
  const expected = (process.env.FF_SCIM_BEARER ?? '').trim();
  if (!expected) return false;
  const header = req.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/.exec(header);
  if (!m) return false;
  const presented = m[1]!;
  // Constant-time compare.
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function toScimUser(u: {
  id: string;
  email: string;
  role: string;
  scim_external_id: string | null;
  scim_active: boolean;
  created_at: Date;
}): ScimUser {
  return {
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
    id: u.id,
    externalId: u.scim_external_id ?? undefined,
    userName: u.email,
    displayName: u.email,
    active: u.scim_active,
    emails: [{ value: u.email, primary: true }],
    meta: {
      resourceType: 'User',
      created: u.created_at.toISOString(),
      location: `${SCIM_BASE_PATH}/Users/${u.id}`,
    },
  };
}

export interface ScimUserPayload {
  userName?: string;
  externalId?: string;
  active?: boolean;
  emails?: { value: string; primary?: boolean }[];
  // Custom extension: send role via the enterprise schema or a custom one.
  // Banks often map via group membership in /Groups; we accept either.
  role?: string;
}

export async function listUsersByFilter(filter: string | null): Promise<ScimUser[]> {
  // Accept the most common filter: userName eq "x@y.com"
  const where: { email?: string } = {};
  if (filter) {
    const m = /userName\s+eq\s+"([^"]+)"/.exec(filter);
    if (m) where.email = m[1]!.toLowerCase();
  }
  const rows = await prisma.user.findMany({
    where,
    take: 200,
    select: {
      id: true,
      email: true,
      role: true,
      scim_external_id: true,
      scim_active: true,
      created_at: true,
    },
  });
  return rows.map(toScimUser);
}

export async function createUserScim(p: ScimUserPayload): Promise<ScimUser> {
  if (!p.userName) throw new Error('SCIM: userName required');
  const email = p.userName.toLowerCase();
  // SCIM-managed accounts get a random unusable password (the IdP is the
  // source of truth; users only sign in via SAML/OIDC).
  const placeholder = await bcrypt.hash(randomBytes(32).toString('base64url'), 12);
  const role = p.role && ['superadmin', 'admin', 'operator'].includes(p.role) ? p.role : 'operator';
  const created = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      password_hash: placeholder,
      role,
      scim_external_id: p.externalId ?? null,
      scim_active: p.active ?? true,
      scim_last_sync_at: new Date(),
    },
    update: {
      scim_external_id: p.externalId ?? null,
      scim_active: p.active ?? true,
      scim_last_sync_at: new Date(),
    },
  });
  return toScimUser({
    id: created.id,
    email: created.email,
    role: created.role,
    scim_external_id: created.scim_external_id,
    scim_active: created.scim_active,
    created_at: created.created_at,
  });
}

export async function getUserScim(id: string): Promise<ScimUser | null> {
  const row = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      role: true,
      scim_external_id: true,
      scim_active: true,
      created_at: true,
    },
  });
  return row ? toScimUser(row) : null;
}

export async function replaceUserScim(id: string, p: ScimUserPayload): Promise<ScimUser | null> {
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) return null;
  const role =
    p.role && ['superadmin', 'admin', 'operator'].includes(p.role) ? p.role : existing.role;
  const updated = await prisma.user.update({
    where: { id },
    data: {
      email: p.userName?.toLowerCase() ?? existing.email,
      scim_external_id: p.externalId ?? existing.scim_external_id,
      scim_active: p.active ?? existing.scim_active,
      role,
      scim_last_sync_at: new Date(),
    },
  });
  return toScimUser({
    id: updated.id,
    email: updated.email,
    role: updated.role,
    scim_external_id: updated.scim_external_id,
    scim_active: updated.scim_active,
    created_at: updated.created_at,
  });
}

export interface ScimPatchOp {
  op: 'add' | 'replace' | 'remove';
  path?: string;
  value?: unknown;
}

export async function patchUserScim(
  id: string,
  ops: ScimPatchOp[],
): Promise<ScimUser | null> {
  const data: Record<string, unknown> = { scim_last_sync_at: new Date() };
  for (const op of ops) {
    if (op.op !== 'replace' && op.op !== 'add') continue;
    if (op.path === 'active' && typeof op.value === 'boolean') data.scim_active = op.value;
    if (op.path === 'userName' && typeof op.value === 'string') {
      data.email = op.value.toLowerCase();
    }
    if (op.path === 'role' && typeof op.value === 'string') {
      if (['superadmin', 'admin', 'operator'].includes(op.value)) data.role = op.value;
    }
  }
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) return null;
  const updated = await prisma.user.update({ where: { id }, data });
  return toScimUser({
    id: updated.id,
    email: updated.email,
    role: updated.role,
    scim_external_id: updated.scim_external_id,
    scim_active: updated.scim_active,
    created_at: updated.created_at,
  });
}

export async function deactivateUserScim(id: string): Promise<boolean> {
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) return false;
  await prisma.user.update({
    where: { id },
    data: { scim_active: false, scim_last_sync_at: new Date() },
  });
  return true;
}

/** Static SCIM endpoints. */
export function serviceProviderConfig() {
  return {
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
    documentationUri: 'https://weco.nexaxt.com/pages/scim.html',
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 200 },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [
      {
        name: 'OAuth Bearer Token',
        description: 'Authentication scheme using the OAuth Bearer Token Standard',
        specUri: 'https://www.rfc-editor.org/info/rfc6750',
        type: 'oauthbearertoken',
        primary: true,
      },
    ],
  };
}

export function resourceTypes() {
  return {
    schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
    Resources: [
      {
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'],
        id: 'User',
        name: 'User',
        endpoint: '/Users',
        description: 'WECO user',
        schema: 'urn:ietf:params:scim:schemas:core:2.0:User',
      },
    ],
    totalResults: 1,
    startIndex: 1,
    itemsPerPage: 1,
  };
}
