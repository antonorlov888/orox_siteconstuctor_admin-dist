import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { clientIp } from '@/lib/session';
import { ipHash, maskIp, lastSuccessfulLogin } from '@/lib/login-history';
import { verifyIntermediateToken, INTERMEDIATE_COOKIE_PW_OK } from '@/lib/twofa';

/**
 * Stage 2 (v0.2.2) — "Last login: <ts> UTC from 94.131.92.* — unfamiliar ⚠️"
 *
 * Gated by the short-lived ff_pw_ok cookie minted by the password-step
 * endpoint (/api/auth/2fa/challenge on first call). No session yet — this
 * route is the BETWEEN-steps surface.
 *
 * The response never leaks a raw IP. We return a masked form (octets 1-3)
 * only when the current request's IP differs from the last-login row.
 */
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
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

  const last = await lastSuccessfulLogin(user.id);
  const ip = clientIp(req);
  const currentHash = ipHash(ip);
  const unfamiliar = !!last && !!currentHash && last.ipHash !== currentHash;

  return NextResponse.json({
    last_login_at: last?.at?.toISOString() ?? null,
    last_login_ip_masked: unfamiliar ? maskIp(ip) : null,
    unfamiliar,
  });
}
