import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { clientIp } from '@/lib/session';
import { requireHostAccess, requireSuperadmin } from '@/lib/grant-guard';
import { audit } from '@/lib/audit';
import { closeTunnel } from '@/lib/tunnel';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  // P1.11: GET host detail requires host-level grant (or full-access role).
  const guard = await requireHostAccess(id);
  if (!guard.ok) return guard.deny;
  const host = await prisma.hostVM.findUnique({
    where: { id },
    select: {
      id: true,
      label: true,
      ip: true,
      ssh_port: true,
      key_version: true,
      renderer_version: true,
      supported_schema_versions: true,
      status: true,
      bootstrap_state: true,
      bootstrap_log_json: true,
      host_key_fingerprint: true,
      expected_commit: true,
      created_at: true,
    },
  });
  if (!host) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json({ host });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  // P1.11: DELETE host is destructive — superadmin only, regardless of grants.
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.deny;
  const userId = guard.userId;
  closeTunnel(id);
  const host = await prisma.hostVM.findUnique({ where: { id } });
  if (!host) return NextResponse.json({ error: 'not found' }, { status: 404 });
  await prisma.$transaction([
    prisma.domain.deleteMany({ where: { host_id: id } }),
    prisma.deployLog.deleteMany({ where: { host_id: id } }),
    prisma.hostVM.delete({ where: { id } }),
  ]);
  await audit({
    actorUserId: userId,
    ip: clientIp(req),
    action: 'host.remove',
    targetType: 'host',
    targetId: id,
    meta: { label: host.label, ip: host.ip },
  });
  return NextResponse.json({ ok: true });
}
