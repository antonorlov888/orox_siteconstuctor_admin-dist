import { NextResponse } from 'next/server';
import { requireHostAccess } from '@/lib/grant-guard';
import { hostClient } from '@/lib/host-client';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  // P1.11: healthz is a read on the host — gate by host access.
  const guard = await requireHostAccess(id);
  if (!guard.ok) return guard.deny;
  try {
    const h = await hostClient.healthz(id);
    return NextResponse.json({ ok: h.ok });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 502 }
    );
  }
}
