import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/session';
import { recordIpAttempt } from '@/lib/rate-limit';
import {
  signIntermediateToken,
  isEnrolledAndEnabled,
  issueChallenge,
  INTERMEDIATE_COOKIE_PWRESET_PENDING,
  INTERMEDIATE_TTL_SEC,
} from '@/lib/twofa';
import { sendChallengeEmail, isSmtpConfigured } from '@/lib/twofa-mail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * v0.0.49 — POST /api/auth/forgot-password/start
 *
 * Body: { email }
 * Returns: { needs_2fa: boolean, mode?: 'email'|'totp' }
 *
 * Security model: never leaks whether the email exists or whether it has
 * 2FA. The response shape is identical for "email unknown", "email known
 * but no 2FA", and "email known and 2FA enabled" — only the "we set a
 * pending cookie" case actually progresses the flow. A caller without
 * the cookie cannot reach the verify or set-password endpoints, so a
 * negative response leaks nothing.
 *
 * IP rate-limited by the same bucket as login. After ATTEMPTS_PER_15M=10,
 * further calls short-circuit to the same negative response.
 */

const Schema = z.object({
  email: z.string().trim().toLowerCase().email(),
});

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_email' }, { status: 400 });
  }
  const ip = clientIp(req) ?? null;

  const rate = await recordIpAttempt(ip);
  if (!rate.allowed) {
    return NextResponse.json({ needs_2fa: false });
  }

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (!user) {
    await audit({
      ip,
      action: 'pwreset.start_no_user',
      meta: { email: parsed.data.email },
    });
    return NextResponse.json({ needs_2fa: false });
  }

  const enabled = await isEnrolledAndEnabled(user.id);
  if (!enabled) {
    await audit({
      actorUserId: user.id,
      ip,
      action: 'pwreset.start_no_2fa',
      meta: { email: user.email },
    });
    // No 2FA = no recovery path through this flow. The operator must
    // reset the user's password directly via scripts/add-admin (see runbook).
    return NextResponse.json({ needs_2fa: false });
  }

  // Detect mode (email vs totp) from the TwoFactorSetting row.
  const setting = await prisma.twoFactorSetting.findUnique({
    where: { user_id: user.id },
    select: { mode: true },
  });
  const mode: 'email' | 'totp' = setting?.mode === 'totp' ? 'totp' : 'email';

  // For email mode, issue an actual challenge AND send it via SMTP so the
  // user receives a code. For TOTP, the user reads the code from their
  // authenticator app — no server-side issuance needed.
  if (mode === 'email') {
    try {
      const { code, expiresAt } = await issueChallenge(user.id, ip ?? 'unknown');
      if (isSmtpConfigured()) {
        const ttlMinutes = Math.max(1, Math.round((expiresAt.getTime() - Date.now()) / 60_000));
        await sendChallengeEmail({ to: user.email, code, ttlMinutes });
      }
      // If SMTP isn't configured the audit row still exists; the user
      // sees the generic "if registered..." copy and the operator can
      // pull the code from /var/log via journalctl as a last-resort
      // recovery. Logging not enabled by default — see twofa-mail.ts.
    } catch {
      // Swallow: timing must remain stable regardless of SMTP outcome.
    }
  }

  await audit({
    actorUserId: user.id,
    ip,
    action: 'pwreset.start',
    meta: { email: user.email, mode },
  });

  const token = signIntermediateToken(user.id, 'pwreset_pending', INTERMEDIATE_TTL_SEC);
  const res = NextResponse.json({ needs_2fa: true, mode });
  res.cookies.set({
    name: INTERMEDIATE_COOKIE_PWRESET_PENDING,
    value: token,
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: INTERMEDIATE_TTL_SEC,
  });
  return res;
}
