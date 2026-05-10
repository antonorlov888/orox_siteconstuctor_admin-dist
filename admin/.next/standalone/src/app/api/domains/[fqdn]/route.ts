import { NextResponse } from 'next/server';
import { requireUserId, clientIp } from '@/lib/session';
import { prisma } from '@/lib/db';
import { hostClient, HostApiError } from '@/lib/host-client';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ fqdn: string }> }
) {
  const userId = await requireUserId().catch(() => null);
  if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { fqdn } = await params;
  const row = await prisma.domain.findUnique({ where: { fqdn } });
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 });
  try {
    // T-02: host-api detaches the site's domain at /sites/:slug/domains
    // (one domain per site in phase 1), so we pass the slug.
    await hostClient.detachDomain(row.host_id, row.slug);
  } catch (err) {
    // Log but still remove the admin row — host may already be gone.
    if (err instanceof HostApiError && err.status !== 404) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
  }
  await prisma.domain.delete({ where: { fqdn } });
  await audit({
    actorUserId: userId,
    ip: clientIp(req),
    action: 'domain.detach',
    targetType: 'domain',
    targetId: fqdn,
  });
  return NextResponse.json({ ok: true });
}
