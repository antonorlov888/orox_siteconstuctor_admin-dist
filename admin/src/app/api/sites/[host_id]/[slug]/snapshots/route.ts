import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/session';
import { requireSiteAccess } from '@/lib/grant-guard';
import { hostClient, HostApiError } from '@/lib/host-client';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * v0.0.76 — Phase 1.4 admin endpoint pair for per-site snapshots.
 *
 *   GET   /api/sites/:host_id/:slug/snapshots  -> { snapshots, retention }
 *   POST  /api/sites/:host_id/:slug/snapshots  -> create + audit + return ts/size
 *
 * Restore lives at /snapshots/[ts]/restore/route.ts so the URL shape mirrors
 * the host-api routes 1:1.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string }> },
) {
  const { host_id, slug } = await params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  try {
    const body = await hostClient.listSnapshots(host_id, slug);
    return NextResponse.json(body);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status === 404 ? 404 : 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string }> },
) {
  const { host_id, slug } = await params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  const userId = guard.userId;
  try {
    const body = await hostClient.createSnapshot(host_id, slug);
    await audit({
      actorUserId: userId,
      ip: clientIp(req),
      action: 'site.snapshot_created',
      targetType: 'site',
      targetId: `${host_id}/${slug}`,
      meta: { ts: body.ts, size: body.size, pruned: body.pruned },
    });
    return NextResponse.json(body, { status: 201 });
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status === 404 ? 404 : 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
