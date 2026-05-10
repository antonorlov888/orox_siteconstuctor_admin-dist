/**
 * P1.10 (v0.0.19) — TOTP 2FA per RFC 6238.
 *
 * Authenticator apps (Google Authenticator, Authy, 1Password, Bitwarden, …)
 * generate 6-digit codes from a shared secret + 30-second time window. WECO
 * stores the secret AES-256-GCM encrypted with AAD bound to user_id (same
 * AAD pattern as the rest of the codebase — see SECURITY.md §I-5).
 *
 * Email 2FA (twofa.ts) remains the default for trial / Starter customers
 * who don't have an authenticator app. TOTP is OPT-IN per user via the
 * Settings → Two-factor authentication tab.
 *
 * Recovery codes: 10 base32 codes printed once at enrollment, bcrypt-hashed
 * in DB, consumed-on-use. The user is prompted to download / print them
 * before TOTP is activated. Without recovery codes a lost authenticator
 * locks the user out and only a superadmin DB rewrite can recover them.
 */

import { authenticator } from 'otplib';
import bcrypt from 'bcryptjs';
import QRCode from 'qrcode';
import { prisma } from './db';
import { encrypt, decrypt } from './crypto';
import { generateRecoveryCodes } from './twofa-recovery';

export { generateRecoveryCodes } from './twofa-recovery';

const BCRYPT_COST = 12;
// v0.0.51: default issuer fallback when no Branding row is supplied. The
// enroll API route now passes Branding.product_name through so the entry
// in the operator's authenticator app reads "Acme Capital Portal — ops@..."
// (or whatever they white-labelled), not the literal default.
const DEFAULT_ISSUER = 'NexaXT WECO';

// otplib defaults to SHA-1 + 30s window + 6 digits = standard Google Authenticator format.
authenticator.options = {
  digits: 6,
  step: 30,
  window: 1, // accept code from previous + next window for clock drift (±30s)
};

/**
 * Begin TOTP enrollment. Generates a fresh secret, persists it as
 * mode='totp' enabled=false (caller must call confirmTotpEnrollment with a
 * valid code from the user's authenticator app to flip enabled=true).
 *
 * Returns:
 *   - secret_base32:  the secret in base32 form (for paste-into-authenticator)
 *   - otpauth_url:    standard otpauth:// URI containing issuer, account, secret
 *   - qr_data_url:    data:image/png base64 PNG of the otpauth_url for QR scan
 *   - recovery_codes: 10 fresh recovery codes (in plaintext — show ONCE then forget)
 */
export async function beginTotpEnrollment(
  userId: string,
  userLabel: string,
  /** v0.0.51 — caller supplies the operator-branded product name from
   *  AppSettings. Falls back to the bundled default if absent. */
  issuer: string = DEFAULT_ISSUER,
): Promise<{
  secret_base32: string;
  otpauth_url: string;
  qr_data_url: string;
  recovery_codes: string[];
}> {
  // Sanitise the issuer for the otpauth URI: spec forbids `:` (label
  // separator) and we strip control chars to be safe. Empty after
  // sanitisation falls back to the default — never let the operator
  // produce an unscannable QR.
  const safeIssuer = (issuer || '').replace(/[:\x00-\x1f]/g, '').trim() || DEFAULT_ISSUER;
  const secret = authenticator.generateSecret(); // base32, 16-32 chars
  const otpauth_url = authenticator.keyuri(userLabel, safeIssuer, secret);
  const qr_data_url = await QRCode.toDataURL(otpauth_url, { errorCorrectionLevel: 'M', margin: 1 });
  const recovery_codes = generateRecoveryCodes();
  const recovery_codes_hash = JSON.stringify(
    await Promise.all(recovery_codes.map((c) => bcrypt.hash(c, BCRYPT_COST))),
  );
  const encrypted_seed = encrypt(secret, userId);
  await prisma.twoFactorSetting.upsert({
    where: { user_id: userId },
    create: {
      user_id: userId,
      mode: 'totp',
      encrypted_seed,
      enabled: false,
      key_version: 1,
      recovery_codes_hash,
    },
    update: {
      mode: 'totp',
      encrypted_seed,
      enabled: false,
      key_version: 1,
      recovery_codes_hash,
    },
  });
  return { secret_base32: secret, otpauth_url, qr_data_url, recovery_codes };
}

/**
 * Confirm enrollment. Verifies the code matches the stored secret and flips
 * enabled=true. Returns true on success.
 */
export async function confirmTotpEnrollment(userId: string, code: string): Promise<boolean> {
  const row = await prisma.twoFactorSetting.findUnique({ where: { user_id: userId } });
  if (!row || row.mode !== 'totp') return false;
  const secret = decrypt(row.encrypted_seed, userId, row.key_version);
  const ok = authenticator.check(code.replace(/\s+/g, ''), secret);
  if (!ok) return false;
  await prisma.twoFactorSetting.update({
    where: { user_id: userId },
    data: { enabled: true, last_used_at: new Date() },
  });
  return true;
}

/**
 * Verify a TOTP code at login time. Constant-time compare via otplib's
 * built-in `check`. Bumps last_used_at on success.
 *
 * v0.0.28 — replay-nonce moved from in-memory Map to Postgres-backed
 * RateLimitEvent.replay(). Closes the "restart wipes nonce window"
 * gap and the "cluster mode races silently" gap from the re-audit.
 * The same (userId, code) within 90s is rejected across all admin
 * processes; only the FIRST process to insert wins.
 */
import { safeReplay } from './rate-limit-db';

const TOTP_NONCE_TTL_MS = 90_000;

export async function verifyTotpCode(userId: string, code: string): Promise<boolean> {
  const row = await prisma.twoFactorSetting.findUnique({ where: { user_id: userId } });
  if (!row || !row.enabled || row.mode !== 'totp') return false;
  const trimmed = code.replace(/\s+/g, '');
  // v0.0.29 — fail closed on rate-limit infra failure. Reserve the nonce
  // BEFORE comparing the code against the secret. If the comparison takes
  // wall-clock and we get racing requests, the Serializable transaction
  // means only the first insert wins; the second sees the row and refuses.
  const r = await safeReplay('totp_replay', userId, trimmed, TOTP_NONCE_TTL_MS);
  if (!r.ok) return false; // Postgres unreachable → refuse the code.
  if (!r.value) return false;
  const secret = decrypt(row.encrypted_seed, userId, row.key_version);
  const ok = authenticator.check(trimmed, secret);
  if (ok) {
    await prisma.twoFactorSetting.update({
      where: { user_id: userId },
      data: { last_used_at: new Date() },
    });
  }
  return ok;
}

/** Test-only stub kept for callers that imported the v0.0.24 helper. */
export function _resetTotpNonces(): void {
  // No-op now — nonces are durable in DB. Tests should call
  // rate-limit-db.reset('totp_replay', userId) instead, or just truncate
  // the table.
}

/**
 * Verify a recovery code. Each code is one-shot: on success the matching
 * hash is removed from the stored array so it can't be reused. If only one
 * code remains the operator's account is flagged for re-enrollment via the
 * audit log (caller's responsibility — twofa-totp.ts is storage-only).
 */
export async function verifyRecoveryCode(
  userId: string,
  code: string,
): Promise<{ ok: boolean; remaining: number }> {
  const row = await prisma.twoFactorSetting.findUnique({ where: { user_id: userId } });
  if (!row || !row.enabled || !row.recovery_codes_hash) return { ok: false, remaining: 0 };
  const hashes = JSON.parse(row.recovery_codes_hash) as string[];
  const normalised = code.replace(/\s+/g, '').toUpperCase();
  let matchedIndex = -1;
  for (let i = 0; i < hashes.length; i++) {
    // bcrypt.compare returns false on bad hash too, no throw.
    if (await bcrypt.compare(normalised, hashes[i])) {
      matchedIndex = i;
      break;
    }
  }
  if (matchedIndex === -1) return { ok: false, remaining: hashes.length };
  const remaining = hashes.filter((_, i) => i !== matchedIndex);
  await prisma.twoFactorSetting.update({
    where: { user_id: userId },
    data: {
      recovery_codes_hash: JSON.stringify(remaining),
      last_used_at: new Date(),
    },
  });
  return { ok: true, remaining: remaining.length };
}

