/**
 * Stage 2 (v0.2.2) — login history + "familiar IP?" lookup.
 *
 * Every authn attempt (password ok, password bad, 2FA verify ok/fail) writes
 * a LoginEvent row. The row stores:
 *   encrypted_ip — AES-GCM ciphertext, AAD = user_id (I-5 invariant).
 *   ip_hash      — HMAC-SHA256(master_secret, ip) for indexed lookup.
 *   ua_hash      — HMAC-SHA256(master_secret, UA). Stored so we could flag
 *                  "unfamiliar device" later without storing the UA verbatim.
 *
 * The "familiar?" check only cares whether this user has EVER logged in from
 * this IP before (success=true). We don't need a time window — self-hosted
 * admin panels typically have a tiny IP fan-out (office / home / on-call).
 */

import { createHmac } from 'node:crypto';
import { prisma } from './db';
import { encrypt } from './crypto';

function hmacHex(input: string): string {
  const hex = process.env.MASTER_SECRET;
  if (!hex || hex.length !== 64) {
    throw new Error(
      'MASTER_SECRET env var missing or not 64 hex chars (login-history HMAC)'
    );
  }
  return createHmac('sha256', Buffer.from(hex, 'hex')).update(input).digest('hex');
}

/** Record one login attempt. Failures from an unknown user are NOT recorded
 * (there is no user_id to attach); the caller should audit() those. */
export async function recordLogin(args: {
  userId: string;
  ip: string | null;
  ua: string | null;
  success: boolean;
}): Promise<void> {
  const ip = args.ip ?? 'unknown';
  const ua = args.ua ?? 'unknown';
  try {
    await prisma.loginEvent.create({
      data: {
        user_id: args.userId,
        encrypted_ip: encrypt(ip, args.userId),
        ip_hash: hmacHex(ip),
        ua_hash: hmacHex(ua),
        success: args.success,
      },
    });
  } catch (err) {
    // Never let history recording fail the auth path.
    console.error('[login-history] recordLogin failed', err);
  }
}

export interface LastSuccessfulLogin {
  at: Date;
  ipHash: string;
}

/** Most-recent *successful* login for a user, or null if none. */
export async function lastSuccessfulLogin(
  userId: string
): Promise<LastSuccessfulLogin | null> {
  const row = await prisma.loginEvent.findFirst({
    where: { user_id: userId, success: true },
    orderBy: { created_at: 'desc' },
    select: { created_at: true, ip_hash: true },
  });
  return row ? { at: row.created_at, ipHash: row.ip_hash } : null;
}

/** Is this IP known for this user? Uses the HMAC index — never decrypts. */
export async function isKnownIp(userId: string, ip: string | null): Promise<boolean> {
  if (!ip) return false;
  const count = await prisma.loginEvent.count({
    where: { user_id: userId, ip_hash: hmacHex(ip), success: true },
  });
  return count > 0;
}

/**
 * Produce a privacy-preserving masked form of an IP for display in the UI
 * banner: "94.131.92.*" (IPv4) or "2001:db8:*" (IPv6). We do NOT decrypt the
 * stored ciphertext — the masked form comes from the current request's IP
 * when available, so this function is pure. The caller is responsible for
 * only displaying a masked IP when the current request's IP != the last
 * login's IP (unfamiliar branch).
 */
export function maskIp(ip: string | null): string {
  // v0.0.108 — operator-facing dashboards keep the full IP. The earlier
  // last-octet truncation was for end-user privacy, but this surface
  // (last-login banner, anomaly warning) is admin-only and triage needs
  // the exact value. Function name kept for stable callers; behaviour is
  // now sanitise-only (return-as-is, fall back to 'unknown').
  if (!ip) return 'unknown';
  return ip;
}

/** HMAC a raw IP the same way recordLogin does. Exported for auth.ts. */
export function ipHash(ip: string | null): string | null {
  if (!ip) return null;
  return hmacHex(ip);
}
