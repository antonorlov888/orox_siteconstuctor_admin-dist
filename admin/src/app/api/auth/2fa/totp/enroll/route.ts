import { NextResponse, type NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { prisma } from '@/lib/db';
import { beginTotpEnrollment, confirmTotpEnrollment } from '@/lib/twofa-totp';
import { safeHit } from '@/lib/rate-limit-db';
import { getBranding } from '@/lib/branding';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * P1.10 — POST /api/auth/2fa/totp/enroll
 *
 * Two-step flow:
 *   1. POST {action: 'begin'}  → server generates fresh secret + recovery
 *      codes + QR data URL. Sets enabled=false. Returns the secret in
 *      base32 form (so the user can paste into apps that don't scan QR).
 *
 *   2. POST {action: 'confirm', code}  → user enters first 6-digit code
 *      from their authenticator. On match, server flips enabled=true.
 *
 * The secret + recovery codes are returned ONCE in the begin response.
 * The frontend MUST display them and require the user to copy/print before
 * advancing — there is no "re-show secret" endpoint by design.
 */
export async function POST(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const ip = clientIp(req) ?? null;

  let body: { action?: string; code?: string; current_password?: string } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { id: uid },
    select: { email: true, password_hash: true },
  });
  if (!user) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  if (body.action === 'begin') {
    // v0.0.24 — require password re-confirmation before generating a new TOTP
    // secret. Stops a stolen-cookie attacker from enrolling THEIR authenticator
    // and grabbing the recovery codes (would lock the real owner out).
    if (!body.current_password || typeof body.current_password !== 'string') {
      return NextResponse.json({ error: 'current_password_required' }, { status: 400 });
    }
    // v0.0.28 — durable rate limit on `begin`. Stops the
    // stolen-cookie + known-password DOS where an attacker repeatedly calls
    // begin to invalidate the legitimate user's previously-saved recovery
    // codes (each begin overwrites recovery_codes_hash). 3 begins / 30 min;
    // 1h lock after that.
    const beginRate = await safeHit('totp_begin', uid, {
      windowMs: 30 * 60 * 1000,
      max: 3,
      lockMs: 60 * 60 * 1000,
    });
    if (!beginRate.ok) {
      return NextResponse.json({ error: 'rate_limit_unavailable' }, { status: 503 });
    }
    if (!beginRate.value.allowed) {
      return NextResponse.json(
        { error: 'rate_limited', retry_in_sec: beginRate.value.retryInSec ?? null },
        { status: 429 },
      );
    }
    const ok = await bcrypt.compare(body.current_password, user.password_hash);
    if (!ok) {
      await audit({
        actorUserId: uid,
        ip,
        action: 'twofa.totp_enroll_bad_password',
        meta: { email: user.email },
      });
      return NextResponse.json({ error: 'wrong_password' }, { status: 401 });
    }
    // v0.0.51 — pass the operator-branded product name through as the
    // TOTP "issuer" so the entry in the user's authenticator app reads
    // e.g. "Acme Capital Portal — ops@firm.example" instead of the
    // bundled "NexaXT WECO" default.
    const branding = await getBranding().catch(() => null);
    const result = await beginTotpEnrollment(
      uid,
      user.email,
      branding?.product_name,
    );
    await audit({
      actorUserId: uid,
      ip,
      action: 'twofa.totp_enroll_begin',
      meta: { email: user.email },
    });
    return NextResponse.json({
      secret_base32: result.secret_base32,
      otpauth_url: result.otpauth_url,
      qr_data_url: result.qr_data_url,
      recovery_codes: result.recovery_codes,
    });
  }

  if (body.action === 'confirm') {
    if (!body.code || typeof body.code !== 'string') {
      return NextResponse.json({ error: 'code_required' }, { status: 400 });
    }
    // v0.0.28 — durable rate limit (replaced in-memory Map with
    // Postgres-backed RateLimitEvent — restart no longer wipes counters).
    const rate = await safeHit('totp_confirm', uid, {
      windowMs: 5 * 60 * 1000,
      max: 6,
      lockMs: 15 * 60 * 1000,
    });
    if (!rate.ok) {
      return NextResponse.json({ error: 'rate_limit_unavailable' }, { status: 503 });
    }
    if (!rate.value.allowed) {
      await audit({
        actorUserId: uid,
        ip,
        action: 'twofa.totp_enroll_rate_limited',
        meta: { email: user.email, retry_in_sec: rate.value.retryInSec ?? null },
      });
      return NextResponse.json(
        { error: 'rate_limited', retry_in_sec: rate.value.retryInSec ?? 900 },
        { status: 429 },
      );
    }
    const ok = await confirmTotpEnrollment(uid, body.code);
    await audit({
      actorUserId: uid,
      ip,
      action: ok ? 'twofa.totp_enroll_confirm' : 'twofa.totp_enroll_failed',
      meta: { email: user.email, ok },
    });
    if (!ok) return NextResponse.json({ error: 'invalid_code' }, { status: 401 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'invalid_action' }, { status: 400 });
}
