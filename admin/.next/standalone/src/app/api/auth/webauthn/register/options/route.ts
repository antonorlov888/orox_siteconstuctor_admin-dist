import { NextResponse, type NextRequest } from 'next/server';
import { requireUserId } from '@/lib/session';
import { startRegistration } from '@/lib/webauthn';
import { prisma } from '@/lib/db';

export const runtime = 'nodejs';

export async function POST(_req: NextRequest): Promise<Response> {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!u) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    const opts = await startRegistration({ userId, userName: u.email });
    return NextResponse.json(opts);
  } catch (err) {
    return NextResponse.json(
      { error: 'webauthn_unconfigured', message: (err as Error).message },
      { status: 503 },
    );
  }
}
