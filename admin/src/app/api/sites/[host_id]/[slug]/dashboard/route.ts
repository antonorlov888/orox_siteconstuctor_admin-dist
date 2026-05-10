/**
 * v0.0.84 — site dashboard proxy.
 *
 * Forwards `GET /api/sites/<host>/<slug>/dashboard` to the host-api over
 * the SSH tunnel and returns the aggregated stats JSON.
 */
import { NextResponse } from 'next/server';
import { requireSiteAccess } from '@/lib/grant-guard';
import { hostClient, HostApiError } from '@/lib/host-client';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string }> },
) {
  const { host_id, slug } = await params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  try {
    const stats = await hostClient.getSiteDashboard(host_id, slug);
    return NextResponse.json(stats);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status === 404 ? 404 : 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
