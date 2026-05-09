/**
 * v0.0.35 — SAML SP metadata endpoint. Auditor's #1.
 *
 * GET /api/auth/saml/metadata returns the XML descriptor the customer's
 * IdP federation team registers in their IdP. Public endpoint — no auth.
 *
 * SCOPE NOTE: vendor (NexaXT) does not run this endpoint; it lives on
 * the customer's admin VM. The customer's superadmin configures
 * IdpConfig via /settings/sso first; only after that does this endpoint
 * return useful metadata.
 */
import { NextResponse } from 'next/server';
import { metadataXml } from '@/lib/saml';

export const runtime = 'nodejs';

export async function GET(): Promise<Response> {
  try {
    const xml = await metadataXml();
    return new NextResponse(xml, {
      status: 200,
      headers: {
        'content-type': 'application/samlmetadata+xml',
        'cache-control': 'no-store',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: 'saml_not_configured', message: (err as Error).message },
      { status: 503 },
    );
  }
}
