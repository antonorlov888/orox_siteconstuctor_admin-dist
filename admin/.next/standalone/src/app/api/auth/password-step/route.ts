import { NextResponse, type NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { recordIpAttempt } from '@/lib/rate-limit';
import {
  INTERMEDIATE_COOKIE_PW_OK,
  INTERMEDIATE_TTL_SEC,
  isEnforced as is2faEnforced,
  isEnrolledAndEnabled,
  sealedModeDecision,
  signIntermediateToken,
} from '@/lib/twofa';
import { isSsoOnly } from '@/lib/oidc';

/**
 * Stage 2 (v0.2.3) — password-step endpoint.
 *
 * This runs BEFORE NextAuth's signIn. It verifies email+password, mints a
 * short-lived signed `ff_pw_ok` cookie, and reports whether 2FA is needed.
 * The login UI then:
 *   - fetches /api/auth/last-login and renders the "last login" banner,
 *   - calls POST /api/auth/2fa/challenge to email a code (if needs_2fa),
 *   - or proceeds straight to NextAuth signIn (if !needs_2fa).
 *
 * We DO NOT log success here — authorize() in lib/auth.ts is still the
 * single source of truth for successful-login rows. This endpoint only
 * logs "password-step failed" so rate-limits + account lockouts still apply.
 *
 * Timing: always run bcrypt.compare even when the user doesn't exist so the
 * "user enumeration" path takes the same wall-clock as "bad password".
 *
 * This is NOT a substitute for the NextAuth authorize() re-check: authorize()
 * runs again on sign-in and enforces account lockout + 2FA cookie presence.
 */
export const runtime = 'nodejs';

const DUMMY_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8PnAhV4MRP.BUcaYdOYtlQuBXb8jey';

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  // v0.0.35 — sealed-mode SSO-only: refuse password path entirely.
  if (isSsoOnly()) {
    await audit({ ip, action: 'login_failed', meta: { reason: 'sso_only_mode' } });
    return NextResponse.json(
      {
        error: 'sso_only',
        message: 'Local password login is disabled. Use the SSO link on the sign-in page.',
      },
      { status: 403 },
    );
  }
  const rate = await recordIpAttempt(ip);
  if (!rate.allowed) {
    await audit({ ip, action: 'login_failed', meta: { reason: 'ip_rate_limited' } });
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  }

  let body: { email?: string; password?: string } = {};
  try {
    body = (await req.json()) as { email?: string; password?: string };
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  const email = body.email?.toLowerCase()?.trim() ?? '';
  const password = body.password ?? '';
  if (!email || !password) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    // Exercise bcrypt for timing symmetry.
    await bcrypt.compare(password, DUMMY_HASH);
    await audit({ ip, action: 'login_failed', meta: { email, reason: 'no_user' } });
    return NextResponse.json({ error: 'invalid' }, { status: 401 });
  }

  // Account lockout — mirrors authorize().
  const now = Date.now();
  if (user.locked_until && user.locked_until.getTime() > now) {
    await bcrypt.compare(password, user.password_hash).catch(() => undefined);
    await audit({
      actorUserId: user.id,
      ip,
      action: 'login_failed',
      meta: { email, reason: 'account_locked' },
    });
    return NextResponse.json({ error: 'invalid' }, { status: 401 });
  }

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    // M-2: charge a failed attempt here too. Previously we deferred the
    // increment to authorize() on the theory that the UI always calls both —
    // but an attacker can skip the UI and hammer password-step directly,
    // never triggering authorize(), and never tripping the per-account
    // lockout. Counting the attempt here closes that bypass. If an honest
    // user does ride the full UI flow, authorize()'s own increment on a
    // successful password (which it won't reach if this step failed) never
    // fires — so there's no double-charge for one submission.
    const attempts = user.failed_attempts + 1;
    const lockoutAtThreshold = attempts >= 5;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failed_attempts: attempts,
        locked_until: lockoutAtThreshold
          ? new Date(Date.now() + 15 * 60 * 1000)
          : user.locked_until,
      },
    });
    await audit({
      actorUserId: user.id,
      ip,
      action: 'login_failed',
      meta: { email, reason: 'bad_password_password_step', attempts },
    });
    return NextResponse.json({ error: 'invalid' }, { status: 401 });
  }
  // Successful password — reset the counter so the user doesn't carry old
  // failures across login windows. authorize() does the same on its own
  // path; keeping them in sync avoids a "you've been logged in but your
  // counter says you've almost tripped lockout" state.
  if (user.failed_attempts > 0) {
    await prisma.user.update({
      where: { id: user.id },
      data: { failed_attempts: 0, locked_until: null },
    });
  }

  const twofaEnabled = await isEnrolledAndEnabled(user.id);
  // v0.0.65 — surface the user's 2FA mode so the login UI can route to the
  // TOTP verifier (no email shipped) instead of the email-OTP challenge.
  let twofaMode: 'email' | 'totp' = 'email';
  if (twofaEnabled) {
    const setting = await prisma.twoFactorSetting.findUnique({
      where: { user_id: user.id },
      select: { mode: true },
    });
    twofaMode = setting?.mode === 'totp' ? 'totp' : 'email';
  }
  // v0.0.32 — sealed mode: privileged users without 2FA are blocked
  // (or forced through enrollment) regardless of FF_REQUIRE_2FA.
  const sealed = sealedModeDecision(
    { role: user.role, created_at: user.created_at },
    twofaEnabled,
  );
  if (sealed === 'deny') {
    await audit({
      actorUserId: user.id,
      ip,
      action: 'login_failed',
      meta: { email, reason: 'sealed_mode_no_2fa', role: user.role },
    });
    return NextResponse.json(
      {
        error: 'mfa_enrollment_required',
        message:
          'This installation enforces 2FA for admin accounts. Ask your superadmin to enroll your account at /settings/twofa.',
      },
      { status: 403 },
    );
  }
  // v0.0.45 — see lib/auth.ts for the same fix. Per-user opt-in (twofaEnabled)
  // ALWAYS enforces. is2faEnforced() / FF_REQUIRE_2FA only governs whether
  // non-enrolled users can log in at all (sealed mode, above).
  const needs2fa = twofaEnabled;
  void is2faEnforced;
  const token = signIntermediateToken(user.id, 'pw_ok', INTERMEDIATE_TTL_SEC);
  const res = NextResponse.json({ needs_2fa: needs2fa, mode: needs2fa ? twofaMode : null });
  res.cookies.set({
    name: INTERMEDIATE_COOKIE_PW_OK,
    value: token,
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: INTERMEDIATE_TTL_SEC,
  });
  return res;
}
