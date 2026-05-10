/**
 * v0.0.35 — OIDC Authorization Code + PKCE initiator. Auditor's #2.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { startOidc } from '@/lib/oidc';

export const runtime = 'nodejs';

export async function GET(req: NextRequest): Promise<Response> {
  const dest = req.nextUrl.searchParams.get('next') ?? '/';
  try {
    const start = await startOidc();
    const res = NextResponse.redirect(start.authorizeUrl);
    res.cookies.set({
      name: 'ff_oidc_state',
      value: `${start.state}:${start.codeVerifier}:${dest}`,
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: 'oidc_not_configured', message: (err as Error).message },
      { status: 503 },
    );
  }
}
