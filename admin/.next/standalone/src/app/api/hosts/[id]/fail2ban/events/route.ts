/**
 * v0.0.127 — recent ban/unban events from the host's /var/log/fail2ban.log.
 *
 *   GET ?limit=N → { events: [{ts, jail, action, ip}, ...] } newest first
 *
 * Read-only; same host-access gate as /fail2ban/banned. Limit clamped
 * server-side at the host-api layer (max 500).
 */
import { NextResponse } from 'next/server';
import { requireHostAccess } from '@/lib/grant-guard';
import { hostClient, HostApiError } from '@/lib/host-client';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const guard = await requireHostAccess(id);
  if (!guard.ok) return guard.deny;
  const url = new URL(req.url);
  const limitParam = url.searchParams.get('limit');
  const limit = limitParam ? Math.max(1, Math.min(500, Number(limitParam) || 100)) : 100;
  try {
    const r = await hostClient.listBanEvents(id, limit);
    return NextResponse.json(r);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
