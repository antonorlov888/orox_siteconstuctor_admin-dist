import { NextResponse, type NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';
import { finishAuthentication } from '@/lib/webauthn';
import { signSsoFinishToken } from '@/lib/sso-finish-token';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/session';
import { prisma } from '@/lib/db';

export const runtime = 'nodejs';

/**
 * v0.0.37 — verify a passkey assertion. On success, mints an
 * sso-finish token (TTL 60s) the frontend POSTs to NextAuth's
 * sso-finish provider, completing login.
 */
export async function POST(req: NextRequest): Promise<Response> {
  let body: { response?: unknown };
  try {
    body = (await req.json()) as { response?: unknown };
  } catch {
    return NextResponse.json({ error: 'bad_json' }, { status: 400 });
  }
  if (!body.response) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  const r = await finishAuthentication(
    body.response as Parameters<typeof finishAuthentication>[0],
  );
  if (!r.ok) {
    await audit({ ip: clientIp(req), action: 'login_failed', meta: { reason: r.reason } });
    return NextResponse.json({ error: r.reason }, { status: 401 });
  }
  const u = await prisma.user.findUnique({
    where: { id: r.userId },
    select: { email: true, locked_until: true },
  });
  if (!u) {
    return NextResponse.json({ error: 'user_missing' }, { status: 401 });
  }
  if (u.locked_until && u.locked_until.getTime() > Date.now()) {
    await audit({
      actorUserId: r.userId,
      ip: clientIp(req),
      action: 'login_failed',
      meta: { reason: 'account_locked', via: 'webauthn' },
    });
    return NextResponse.json({ error: 'account_locked' }, { status: 401 });
  }
  const jti = randomBytes(16).toString('hex');
  const token = signSsoFinishToken({
    uid: r.userId,
    email: u.email,
    mode: 'oidc', // sso-finish-token enum is 'saml'|'oidc'; webauthn is treated as
    // SSO-style (issued by sub-system). Future v0.0.38 will widen the enum.
    jti,
  });
  return NextResponse.json({ ok: true, token });
}
