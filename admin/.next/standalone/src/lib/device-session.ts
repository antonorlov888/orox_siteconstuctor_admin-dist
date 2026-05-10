/**
 * v0.0.37 — Device-bound sessions. Auditor's #8.
 *
 * SCOPE NOTE: customer-side; this module enforces UA + IP-class binding
 * on every request so a stolen JWT cookie cannot be reused from a
 * different machine / network.
 *
 * Strategy:
 *   - Every successful login mints a `DeviceSession` keyed by JWT jti
 *     with HMAC(UA), IP-class (e.g. 'v4:public', 'v4:rfc1918', 'v6'),
 *     and via='password' | 'saml' | 'oidc' | 'webauthn'.
 *   - The middleware (or session.ts) checks each request:
 *       1. Read jti from JWT.
 *       2. Look up DeviceSession.
 *       3. Compare HMAC(UA) + IP-class.
 *       4. Mismatch → mark revoked + force re-auth.
 *   - The IP CHECK is "class" not "exact IP" so legitimate users moving
 *     between Wi-Fi / mobile don't get logged out, but a public→private
 *     class change (someone replaying from inside the office) trips.
 *
 * FF_DEVICE_SESSION_BIND_IP=1 toggles strict IP equality (banks).
 */

import { createHmac } from 'node:crypto';
import { prisma } from './db';

function uaHash(ua: string): string {
  const secret = process.env.NEXTAUTH_SECRET ?? '';
  return createHmac('sha256', secret).update(ua).digest('base64url').slice(0, 32);
}

export function ipClass(ip: string | null | undefined): string {
  if (!ip) return 'unknown';
  if (ip.includes(':')) return 'v6';
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  if (!m) return 'unknown';
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 10) return 'v4:rfc1918:10';
  if (a === 172 && b >= 16 && b <= 31) return 'v4:rfc1918:172';
  if (a === 192 && b === 168) return 'v4:rfc1918:192';
  if (a === 127) return 'v4:loopback';
  if (a === 169 && b === 254) return 'v4:link-local';
  if (a === 100 && b >= 64 && b <= 127) return 'v4:cgnat';
  return 'v4:public';
}

export interface CreateSessionParams {
  jti: string;
  userId: string;
  ip: string | null;
  ua: string | null;
  via: 'password' | 'saml' | 'oidc' | 'webauthn';
}

export async function createDeviceSession(p: CreateSessionParams): Promise<void> {
  await prisma.deviceSession.create({
    data: {
      jti: p.jti,
      user_id: p.userId,
      ua_hash: uaHash(p.ua ?? ''),
      ip_class: ipClass(p.ip),
      first_ip: p.ip ?? null,
      user_agent: (p.ua ?? '').slice(0, 200),
      via: p.via,
    },
  });
}

/** Verify a session matches the request's UA + IP class. Returns
 *  { ok: true } or { ok: false, reason }. */
export async function verifyDeviceSession(p: {
  jti: string;
  userId: string;
  ip: string | null;
  ua: string | null;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const row = await prisma.deviceSession.findUnique({ where: { jti: p.jti } });
  if (!row) return { ok: false, reason: 'session_not_found' };
  if (row.user_id !== p.userId) return { ok: false, reason: 'user_mismatch' };
  if (row.revoked_at) return { ok: false, reason: 'revoked' };

  const expectedUa = uaHash(p.ua ?? '');
  if (row.ua_hash !== expectedUa) return { ok: false, reason: 'ua_mismatch' };

  const expectedClass = ipClass(p.ip);
  if (process.env.FF_DEVICE_SESSION_BIND_IP === '1') {
    // Strict-mode: exact IP match.
    if (row.first_ip && p.ip && row.first_ip !== p.ip) {
      return { ok: false, reason: 'ip_changed' };
    }
  } else {
    if (row.ip_class !== expectedClass) return { ok: false, reason: 'ip_class_changed' };
  }

  // Touch last_seen_at — best-effort, ignore failures.
  prisma.deviceSession
    .update({
      where: { jti: p.jti },
      data: { last_seen_at: new Date() },
    })
    .catch(() => undefined);

  return { ok: true };
}

export async function revokeDeviceSession(jti: string): Promise<void> {
  await prisma.deviceSession.updateMany({
    where: { jti, revoked_at: null },
    data: { revoked_at: new Date() },
  });
}

export async function listUserSessions(userId: string) {
  return prisma.deviceSession.findMany({
    where: { user_id: userId },
    orderBy: { last_seen_at: 'desc' },
    select: {
      jti: true,
      created_at: true,
      last_seen_at: true,
      revoked_at: true,
      via: true,
      ip_class: true,
      user_agent: true,
    },
  });
}

export const _uaHashForTest = uaHash;
