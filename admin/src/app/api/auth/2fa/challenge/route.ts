import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { recordIpAttempt } from '@/lib/rate-limit';
import { safeHit } from '@/lib/rate-limit-db';
import { issueChallenge, INTERMEDIATE_COOKIE_PW_OK, verifyIntermediateToken } from '@/lib/twofa';
import { sendChallengeEmail, isSmtpConfigured } from '@/lib/twofa-mail';

/**
 * Stage 2 (v0.2.3) — POST /api/auth/2fa/challenge.
 *
 * Gated by the short-lived ff_pw_ok cookie (no fresh password = no code).
 * Rate-limited per-IP via the existing admin/src/lib/rate-limit.ts bucket.
 * Always returns 200 when the ff_pw_ok cookie is valid — the email may or
 * may not actually be sent depending on SMTP configuration, so we don't
 * surface delivery failure here.
 */
export const runtime = 'nodejs';

const CHALLENGE_TTL_MIN = 5;
// v0.0.28 — moved per-user rate limit to durable Postgres-backed store
// (lib/rate-limit-db.ts). Process restart no longer wipes the counter.

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const rate = await recordIpAttempt(ip);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  }

  const cookie = req.cookies.get(INTERMEDIATE_COOKIE_PW_OK)?.value ?? null;
  const payload = verifyIntermediateToken(cookie);
  if (!payload || payload.phase !== 'pw_ok') {
    return NextResponse.json({ error: 'no_pending_login' }, { status: 401 });
  }
  const user = await prisma.user.findUnique({
    where: { id: payload.uid },
    select: { id: true, email: true },
  });
  if (!user) return NextResponse.json({ error: 'no_user' }, { status: 401 });

  // v0.0.29: durable per-user rate limit AFTER user resolution. Fails
  // closed (503) on Postgres outage so an attacker can't ride a hiccup.
  const uRate = await safeHit('2fa_challenge', user.id, {
    windowMs: 5 * 60 * 1000,
    max: 5,
    lockMs: 20 * 60 * 1000,
  });
  if (!uRate.ok) {
    return NextResponse.json({ error: 'rate_limit_unavailable' }, { status: 503 });
  }
  if (!uRate.value.allowed) {
    await audit({
      actorUserId: user.id,
      ip,
      action: '2fa.challenge_rate_limited',
      meta: { email: user.email, retry_in_sec: uRate.value.retryInSec ?? null },
    });
    return NextResponse.json(
      { error: 'rate_limited', retry_in_sec: uRate.value.retryInSec ?? null },
      { status: 429 },
    );
  }

  const { code, expiresAt } = await issueChallenge(user.id, ip ?? 'unknown');
  const smtpOn = isSmtpConfigured();
  if (smtpOn) {
    await sendChallengeEmail({ to: user.email, code, ttlMinutes: CHALLENGE_TTL_MIN });
  }
  await audit({
    actorUserId: user.id,
    ip,
    action: '2fa.challenge_sent',
    meta: { email: user.email, smtp_delivered: smtpOn },
  });
  return NextResponse.json({
    ok: true,
    expires_at: expiresAt.toISOString(),
    smtp_delivered: smtpOn,
  });
}
