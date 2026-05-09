import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/session';
import { requireSiteAccess } from '@/lib/grant-guard';
import { hostClient, HostApiError } from '@/lib/host-client';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * v0.0.76 — restore a snapshot. Audited as site.snapshot_restored. After
 * the host swaps directories the renderer is invoked synchronously; if
 * rendering fails we bubble the stderr tail so the operator can fix.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string; ts: string }> },
) {
  const { host_id, slug, ts } = await params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  const userId = guard.userId;
  if (!/^\d{8}T\d{6}Z$/.test(ts)) {
    return NextResponse.json({ error: 'invalid_ts' }, { status: 400 });
  }
  try {
    const body = await hostClient.restoreSnapshot(host_id, slug, ts);
    await audit({
      actorUserId: userId,
      ip: clientIp(req),
      action: 'site.snapshot_restored',
      targetType: 'site',
      targetId: `${host_id}/${slug}`,
      meta: {
        ts,
        render_ok: body.render.ok,
        preserved_prev: body.restore.preserved_prev,
      },
    });
    return NextResponse.json(body);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status === 404 ? 404 : 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
