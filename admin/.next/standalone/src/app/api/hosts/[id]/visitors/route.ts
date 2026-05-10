/**
 * v0.0.127 — host-wide visitor analytics summary for the host detail page.
 *
 *   GET → { totals, per_site, top_paths_24h, top_documents_24h, recent_visits }
 *
 * Read-only. Same per-host RBAC gate as /api/hosts/[id]/fail2ban.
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
    const r = await hostClient.getVisitorSummary(id);
    return NextResponse.json(r);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
