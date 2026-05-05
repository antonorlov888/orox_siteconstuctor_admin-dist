import { NextResponse, type NextRequest } from 'next/server';
import { requireUserId, clientIp } from '@/lib/session';
import { finishRegistration } from '@/lib/webauthn';
import { audit } from '@/lib/audit';

export const runtime = 'nodejs';

export async function POST(req: NextRequest): Promise<Response> {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  let body: { response?: unknown; deviceLabel?: string };
  try {
    body = (await req.json()) as { response?: unknown; deviceLabel?: string };
  } catch {
    return NextResponse.json({ error: 'bad_json' }, { status: 400 });
  }
  if (!body.response) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const r = await finishRegistration(
    userId,
    body.response as Parameters<typeof finishRegistration>[1],
    body.deviceLabel ?? 'unnamed device',
  );
  if (!r.ok) {
    await audit({
      actorUserId: userId,
      ip: clientIp(req),
      action: 'twofa.totp_enroll_failed',
      meta: { method: 'webauthn', reason: r.reason },
    });
    return NextResponse.json({ error: r.reason }, { status: 400 });
  }
  await audit({
    actorUserId: userId,
    ip: clientIp(req),
    action: 'twofa.totp_enroll_confirm',
    meta: { method: 'webauthn', deviceLabel: body.deviceLabel ?? 'unnamed' },
  });
  return NextResponse.json({ ok: true });
}
