import { NextResponse, type NextRequest } from 'next/server';
import { startAuthentication } from '@/lib/webauthn';
import { prisma } from '@/lib/db';

export const runtime = 'nodejs';

/**
 * v0.0.37 — request a passkey challenge.
 * Optional body: { email } — restricts allowCredentials to that user's
 * registered passkeys. When omitted, returns a discoverable-credential
 * challenge (any passkey on the device can authenticate).
 */
export async function POST(req: NextRequest): Promise<Response> {
  let userId: string | null = null;
  try {
    const body = (await req.json().catch(() => ({}))) as { email?: string };
    if (body?.email) {
      const u = await prisma.user.findUnique({
        where: { email: body.email.toLowerCase() },
        select: { id: true },
      });
      userId = u?.id ?? null;
    }
  } catch {
    /* ignore */
  }
  try {
    const opts = await startAuthentication(userId);
    return NextResponse.json(opts);
  } catch (err) {
    return NextResponse.json(
      { error: 'webauthn_unconfigured', message: (err as Error).message },
      { status: 503 },
    );
  }
}
