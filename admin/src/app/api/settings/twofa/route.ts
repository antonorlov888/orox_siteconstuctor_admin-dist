import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import {
  confirmEnrollment,
  disableForUser,
  enrollUser,
  isEnforced,
  isTotpOnly,
  issueChallenge,
  verifyChallenge,
} from '@/lib/twofa';
import { isSmtpConfigured, sendChallengeEmail } from '@/lib/twofa-mail';

/**
 * Stage 2 (v0.2.3) — 2FA enrollment + disable.
 *
 * POST /api/settings/twofa
 *   body: { action: 'enroll' }  → creates a disabled TwoFactorSetting row
 *                                  and emails a test code.
 *   body: { action: 'confirm', code: string } → verifies the test code and
 *                                  flips enabled=true.
 *   body: { action: 'disable' } → sets enabled=false.
 *
 * If FF_REQUIRE_2FA=1 and SMTP is unset, 'enroll' refuses: the product
 * invariant is that enforcement means every enrollment can reach the user.
 */
export const runtime = 'nodejs';

const CHALLENGE_TTL_MIN = 5;

export async function POST(req: NextRequest) {
  let uid: string;
  try {
    uid = await requireUserId();
  } catch {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const ip = clientIp(req) ?? 'unknown';

  let body: { action?: string; code?: string } = {};
  try {
    body = (await req.json()) as { action?: string; code?: string };
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  if (body.action === 'enroll') {
    // v0.0.30 — refuse email-2FA enrollment when FF_TOTP_ONLY=1. Bank-grade
    // deployments enable phishing-resistant-MFA-only and route every user
    // to TOTP. Existing email-2FA users keep working until they re-enroll.
    if (isTotpOnly()) {
      return NextResponse.json(
        {
          error: 'totp_only',
          detail:
            'This deployment enforces phishing-resistant MFA. Use the authenticator-app (TOTP) enrollment at /settings/twofa instead.',
        },
        { status: 400 }
      );
    }
    if (isEnforced() && !isSmtpConfigured()) {
      return NextResponse.json(
        {
          error: 'smtp_required',
          detail:
            'FF_REQUIRE_2FA=1 but SMTP_URL/SMTP_FROM are empty. Configure SMTP or unset enforcement before enrolling.',
        },
        { status: 400 }
      );
    }
    await enrollUser(uid);
    const user = await prisma.user.findUnique({ where: { id: uid }, select: { email: true } });
    if (!user) return NextResponse.json({ error: 'no_user' }, { status: 401 });
    const { code, expiresAt } = await issueChallenge(uid, ip);
    if (isSmtpConfigured()) {
      await sendChallengeEmail({ to: user.email, code, ttlMinutes: CHALLENGE_TTL_MIN });
    }
    await audit({ actorUserId: uid, ip, action: '2fa.enroll', meta: { email: user.email } });
    return NextResponse.json({
      ok: true,
      expires_at: expiresAt.toISOString(),
      smtp_delivered: isSmtpConfigured(),
    });
  }

  if (body.action === 'confirm') {
    const code = body.code?.trim() ?? '';
    if (!/^[0-9]{6}$/.test(code)) {
      return NextResponse.json({ error: 'bad_code' }, { status: 400 });
    }
    const r = await verifyChallenge(uid, code);
    if (!r.ok) {
      await audit({ actorUserId: uid, ip, action: '2fa.verify_failed', meta: { reason: r.reason } });
      return NextResponse.json({ error: r.reason }, { status: 401 });
    }
    await confirmEnrollment(uid);
    await audit({ actorUserId: uid, ip, action: '2fa.verify_ok', meta: { context: 'enroll_confirm' } });
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'disable') {
    await disableForUser(uid);
    await audit({ actorUserId: uid, ip, action: '2fa.disabled' });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'unknown_action' }, { status: 400 });
}
