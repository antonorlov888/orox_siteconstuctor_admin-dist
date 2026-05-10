import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { clientIp } from '@/lib/session';
import { requireSiteAccess } from '@/lib/grant-guard';
import { audit } from '@/lib/audit';
import { setHostDefaultSite } from '@/lib/host-default-site';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteCtx { params: Promise<{ host_id: string; slug: string }> }

/**
 * v0.0.9 — POST /api/sites/:host_id/:slug/default
 *
 * Mark this site as the host's default (serves at `http://<host-ip>/`).
 * SSHes in, writes /etc/ff-host/default-site, re-runs bootstrap.sh to
 * regenerate the nginx IP-fallback vhost.
 */
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const { host_id, slug } = await ctx.params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  const uid = guard.userId;
  const ip = clientIp(req) ?? null;

  const host = await prisma.hostVM.findUnique({ where: { id: host_id } });
  if (!host) return NextResponse.json({ error: 'host_not_found' }, { status: 404 });
  // v0.0.98 — see api/sites/route.ts: gate on bootstrap_state, not status.
  if (host.bootstrap_state !== 'ok') {
    return NextResponse.json(
      { error: `host bootstrap_state=${host.bootstrap_state}, cannot set default site` },
      { status: 409 }
    );
  }

  try {
    const r = await setHostDefaultSite(host.id, slug);
    if (r.code !== 0) {
      return NextResponse.json(
        { error: 'set_default_failed', code: r.code, detail: r.stderr.slice(-500) },
        { status: 502 }
      );
    }
    await audit({
      actorUserId: uid,
      ip,
      action: 'site.set_default',
      targetType: 'site',
      targetId: `${host.id}/${slug}`,
      meta: { slug },
    });
    return NextResponse.json({ ok: true, default_slug: slug });
  } catch (err) {
    return NextResponse.json(
      { error: 'set_default_failed', detail: (err as Error).message },
      { status: 500 }
    );
  }
}
