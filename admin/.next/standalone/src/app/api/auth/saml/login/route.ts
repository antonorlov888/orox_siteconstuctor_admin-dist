/**
 * v0.0.35 — SAML AuthnRequest initiator. Auditor's #1.
 *
 * GET /api/auth/saml/login → 302 to IdP entry point.
 * Carries a relay-state cookie so the post-ACS redirect lands the user
 * on the page they originally requested.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { buildLoginUrl } from '@/lib/saml';
import { randomBytes } from 'node:crypto';

export const runtime = 'nodejs';

export async function GET(req: NextRequest): Promise<Response> {
  const dest = req.nextUrl.searchParams.get('next') ?? '/';
  // Generate an opaque relay state; bind to a cookie so the ACS handler
  // can verify the assertion came from the same browser session.
  const relayState = randomBytes(16).toString('hex');
  try {
    const url = await buildLoginUrl(relayState);
    const res = NextResponse.redirect(url);
    res.cookies.set({
      name: 'ff_saml_relay',
      value: `${relayState}:${dest}`,
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: 'saml_not_configured', message: (err as Error).message },
      { status: 503 },
    );
  }
}
