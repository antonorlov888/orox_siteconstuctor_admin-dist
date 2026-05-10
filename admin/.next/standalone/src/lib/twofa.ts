/**
 * Stage 2 (v0.2.3) — email 2FA: enrollment, challenge issuance, verification.
 *
 * Model:
 *   TwoFactorSetting   — one row per enrolled user. encrypted_seed is an
 *                        HMAC key used for future TOTP rotation / seed
 *                        rotation; for Stage 2 we issue 6-digit random
 *                        challenges, not TOTP, but we keep the seed so a
 *                        later feature flip can switch without a migration.
 *   TwoFactorChallenge — one row per issued code. bcrypt-hashed, 5-minute
 *                        TTL, max 5 wrong attempts before the row is marked
 *                        consumed (attempts-out).
 *
 * Enforcement is env-gated: FF_REQUIRE_2FA=1 flips the auth flow into "after
 * password OK, require ff_2fa_ok cookie". Until then, 2FA is enrollable but
 * not forced — users who've opted in still go through the step.
 */

import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma } from './db';
import { encrypt, decrypt } from './crypto';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
// M-4: bumped from 10 to 12. A stolen code_hash row takes roughly 4x longer
// to attack offline; enrollment is infrequent so the extra ~300ms at hash
// time is invisible in the UI.
const BCRYPT_COST = 12;

/** Is 2FA enforced across the admin? Env-gated so dev flow doesn't break. */
export function isEnforced(): boolean {
  return process.env.FF_REQUIRE_2FA === '1';
}

/**
 * v0.0.30 — phishing-resistant-MFA-only mode.
 * When `FF_TOTP_ONLY=1`, /api/settings/twofa (email enrollment) refuses
 * new enrollments — operators must use the TOTP path. Email is NIST
 * 800-63B AAL1; TOTP is AAL2. Banks that need AAL2 set this flag.
 * Existing email-2FA enrollments keep working until the user re-enrolls
 * via TOTP; admins can force a wipe with `node scripts/dist/scripts/disable-email-2fa.js`.
 */
export function isTotpOnly(): boolean {
  return process.env.FF_TOTP_ONLY === '1';
}

/**
 * v0.0.32 — sealed mode. The bank-acceptable answer to "is MFA actually
 * enforced?" When `FF_SEALED_MODE=1`:
 *   - Privileged users (admin / superadmin) with `enabled=false` cannot
 *     log in: password-step returns 403 with `code='mfa_enrollment_required'`.
 *   - The boot-time check `assertSealedMode()` (called from instrumentation)
 *     refuses to start the server if any privileged user lacks an enabled
 *     2FA setting AND no grace window is configured.
 *   - Operator-role users may still log in without 2FA — they have no
 *     destructive privileges by default (lib/grants.ts gates writes).
 *
 * Before flipping `FF_SEALED_MODE=1`, the operator MUST enroll every
 * privileged user via the TOTP enrollment flow at /settings/twofa, OR set
 * `FF_SEALED_MODE_GRACE_DAYS=N` to allow new privileged users an N-day
 * window to enroll on first login (a row in `User.created_at` newer than
 * `now - N days` and `enabled=false` is allowed; counter resets on enroll).
 */
export function isSealedMode(): boolean {
  return process.env.FF_SEALED_MODE === '1';
}

export function sealedGraceDays(): number {
  const v = Number(process.env.FF_SEALED_MODE_GRACE_DAYS ?? '0');
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

/**
 * v0.0.32 — Decide if the given user is allowed to complete login under
 * sealed-mode rules. Returns 'allow' if 2FA is enabled or the user is a
 * non-privileged operator. Returns 'enroll' if sealed mode is on, the
 * user is privileged, and they are within the grace window. Returns
 * 'deny' if sealed mode is on, the user is privileged, has no 2FA, and
 * is past the grace window.
 */
export function sealedModeDecision(
  user: { role: string; created_at: Date },
  twofaEnabled: boolean,
): 'allow' | 'enroll' | 'deny' {
  if (!isSealedMode()) return 'allow';
  const isPrivileged = user.role === 'admin' || user.role === 'superadmin';
  if (!isPrivileged) return 'allow';
  if (twofaEnabled) return 'allow';
  const grace = sealedGraceDays();
  if (grace <= 0) return 'deny';
  const cutoff = Date.now() - grace * 24 * 60 * 60 * 1000;
  return user.created_at.getTime() > cutoff ? 'enroll' : 'deny';
}

/** Generate a 6-digit numeric code, zero-padded. */
export function generateCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/** Does this user have an enabled 2FA setting? */
export async function isEnrolledAndEnabled(userId: string): Promise<boolean> {
  const row = await prisma.twoFactorSetting.findUnique({ where: { user_id: userId } });
  return !!row && row.enabled === true;
}

/**
 * Enroll a user. Generates a 32-byte random seed, AES-GCM encrypts with
 * AAD=user_id, inserts or updates the row with enabled=false. The caller
 * then sends a test challenge and flips enabled=true on successful verify.
 */
export async function enrollUser(userId: string): Promise<void> {
  const seed = randomBytes(32).toString('hex');
  const encrypted_seed = encrypt(seed, userId);
  await prisma.twoFactorSetting.upsert({
    where: { user_id: userId },
    create: {
      user_id: userId,
      encrypted_seed,
      enabled: false,
      key_version: 1,
    },
    update: {
      encrypted_seed,
      enabled: false,
      key_version: 1,
    },
  });
}

/** Disable 2FA for a user. Leaves the row so last_used_at is preserved. */
export async function disableForUser(userId: string): Promise<void> {
  await prisma.twoFactorSetting.updateMany({
    where: { user_id: userId },
    data: { enabled: false },
  });
}

/** Flip `enabled=true` once a user has proven they can read codes. */
export async function confirmEnrollment(userId: string): Promise<void> {
  await prisma.twoFactorSetting.update({
    where: { user_id: userId },
    data: { enabled: true },
  });
}

/** Return decrypted seed for this user (or null if not enrolled). */
export async function getSeed(userId: string): Promise<string | null> {
  const row = await prisma.twoFactorSetting.findUnique({ where: { user_id: userId } });
  if (!row) return null;
  return decrypt(row.encrypted_seed, userId, row.key_version);
}

/**
 * Issue a new challenge. Invalidates any still-open challenges for this user
 * so the "resend" button always supersedes. Returns the plaintext code so the
 * caller can mail it. The DB only stores the bcrypt hash.
 */
export async function issueChallenge(
  userId: string,
  ip: string
): Promise<{ code: string; expiresAt: Date }> {
  // Supersede any open challenges.
  await prisma.twoFactorChallenge.updateMany({
    where: { user_id: userId, consumed_at: null },
    data: { consumed_at: new Date() },
  });
  const code = generateCode();
  const code_hash = await bcrypt.hash(code, BCRYPT_COST);
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
  await prisma.twoFactorChallenge.create({
    data: {
      user_id: userId,
      code_hash,
      expires_at: expiresAt,
      ip,
    },
  });
  return { code, expiresAt };
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: 'no_challenge' | 'expired' | 'too_many_attempts' | 'bad_code' };

/**
 * Verify a code. Constant-time-ish: always runs bcrypt.compare, even when the
 * newest challenge is expired/consumed, to avoid leaking branch-timing.
 */
export async function verifyChallenge(userId: string, code: string): Promise<VerifyResult> {
  const row = await prisma.twoFactorChallenge.findFirst({
    where: { user_id: userId, consumed_at: null },
    orderBy: { created_at: 'desc' },
  });
  // Dummy compare so absent / expired paths take roughly the same time as
  // the real compare. The fallback hash is a throwaway 10-cost bcrypt.
  const fallback = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8PnAhV4MRP.BUcaYdOYtlQuBXb8jey';
  if (!row) {
    await bcrypt.compare(code, fallback);
    return { ok: false, reason: 'no_challenge' };
  }
  if (row.expires_at.getTime() < Date.now()) {
    await bcrypt.compare(code, fallback);
    return { ok: false, reason: 'expired' };
  }
  if (row.attempts >= MAX_ATTEMPTS) {
    await bcrypt.compare(code, fallback);
    return { ok: false, reason: 'too_many_attempts' };
  }
  const match = await bcrypt.compare(code, row.code_hash);
  if (!match) {
    await prisma.twoFactorChallenge.update({
      where: { id: row.id },
      data: { attempts: { increment: 1 } },
    });
    return { ok: false, reason: 'bad_code' };
  }
  // Success: consume + bump last_used_at on the setting.
  await prisma.$transaction([
    prisma.twoFactorChallenge.update({
      where: { id: row.id },
      data: { consumed_at: new Date() },
    }),
    prisma.twoFactorSetting.updateMany({
      where: { user_id: userId },
      data: { last_used_at: new Date() },
    }),
  ]);
  return { ok: true };
}

/**
 * Sign the short-lived intermediate cookie payload.
 *
 * Phases:
 *   'pw_ok'             — password verified, awaiting 2FA challenge (login flow).
 *   '2fa_ok'            — both factors verified, NextAuth signIn can consume (login flow).
 *   'pwreset_pending'   — v0.0.49: forgot-password flow asked for 2FA, awaiting code.
 *   'pwreset_ok'        — v0.0.49: 2FA code verified, set-password endpoint may consume.
 */
export function signIntermediateToken(
  userId: string,
  phase: 'pw_ok' | '2fa_ok' | 'pwreset_pending' | 'pwreset_ok',
  ttlSec: number
): string {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('NEXTAUTH_SECRET missing');
  const payload = { uid: userId, phase, exp: Math.floor(Date.now() / 1000) + ttlSec };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export interface IntermediatePayload {
  uid: string;
  phase: 'pw_ok' | '2fa_ok' | 'pwreset_pending' | 'pwreset_ok';
  exp: number;
}

export function verifyIntermediateToken(token: string | null | undefined):
  | IntermediatePayload
  | null {
  if (!token) return null;
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) return null;
  const idx = token.lastIndexOf('.');
  if (idx < 0) return null;
  const body = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expect = createHmac('sha256', secret).update(body).digest('base64url');
  // H-3: timing-safe compare so a remote attacker can't recover the signature
  // byte-by-byte via RTT side-channels. timingSafeEqual requires matching
  // byte lengths — pre-check to avoid its throw, then compare as bytes.
  const a = Buffer.from(expect, 'base64url');
  const b = Buffer.from(sig, 'base64url');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let payload: IntermediatePayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as IntermediatePayload;
  } catch {
    return null;
  }
  if (payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

export const INTERMEDIATE_COOKIE_PW_OK = 'ff_pw_ok';
export const INTERMEDIATE_COOKIE_2FA_OK = 'ff_2fa_ok';
// v0.0.49 — forgot-password flow uses two cookies of the same shape.
// Pending = "we know who you are AND you have 2FA enabled — present a code".
// OK     = "code verified — POST /api/auth/forgot-password/set-password to land a new hash".
export const INTERMEDIATE_COOKIE_PWRESET_PENDING = 'ff_pwreset_pending';
export const INTERMEDIATE_COOKIE_PWRESET_OK = 'ff_pwreset_ok';
export const INTERMEDIATE_TTL_SEC = 5 * 60;
