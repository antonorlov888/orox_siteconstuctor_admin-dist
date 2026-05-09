/**
 * v0.0.86 — host stats proxy.
 */
import { NextResponse } from 'next/server';
import { requireHostAccess } from '@/lib/grant-guard';
import { hostClient, HostApiError } from '@/lib/host-client';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const guard = await requireHostAccess(id);
  if (!guard.ok) return guard.deny;
  try {
    const r = await hostClient.getHostStats(id);
    return NextResponse.json(r);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
