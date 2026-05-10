/**
 * v0.0.85 — fail2ban admin proxy.
 *
 *   GET                       → list current bans across known jails
 *   POST { ip, jail }         → ban
 *   DELETE { ip, jail }       → unban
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
    const r = await hostClient.listBans(id);
    return NextResponse.json(r);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

async function readBanBody(req: Request): Promise<{ ip?: string; jail?: string }> {
  return (await req.json().catch(() => ({}))) as { ip?: string; jail?: string };
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const guard = await requireHostAccess(id);
  if (!guard.ok) return guard.deny;
  const body = await readBanBody(req);
  if (!body.ip || !body.jail) return NextResponse.json({ error: 'missing_ip_or_jail' }, { status: 400 });
  try {
    const r = await hostClient.banIp(id, body.ip, body.jail);
    return NextResponse.json(r, { status: r.ok ? 200 : 400 });
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const guard = await requireHostAccess(id);
  if (!guard.ok) return guard.deny;
  const body = await readBanBody(req);
  if (!body.ip || !body.jail) return NextResponse.json({ error: 'missing_ip_or_jail' }, { status: 400 });
  try {
    const r = await hostClient.unbanIp(id, body.ip, body.jail);
    return NextResponse.json(r, { status: r.ok ? 200 : 400 });
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
