/**
 * v0.0.83 — compliance bundle proxy.
 *
 * Forwards the host-api tar.gz stream to the operator's browser. We
 * buffer the bundle in memory because the SSH-tunneled fetch returns
 * an arrayBuffer; for sites with very large PDF inventories this could
 * be tens of MB. That's fine for the typical SPV — the cap is the host
 * VM's `/var/sites/<slug>` size, which is already documented as
 * single-digit GB on standard deals.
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
    const result = await hostClient.fetchComplianceBundle(host_id, slug);
    return new Response(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        'Content-Type': result.contentType,
        'Content-Disposition': result.contentDisposition,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status === 404 ? 404 : 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
