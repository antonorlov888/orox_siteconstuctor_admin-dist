/**
 * v0.0.80 — investor roster proxy.
 *
 *   GET                     → list emails
 *   POST { email }          → add
 *   DELETE { email }        → remove (email in body)
 *   PUT { email }           → mint preview magic-link path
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
    const result = await hostClient.listInvestors(host_id, slug);
    return NextResponse.json(result);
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
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  if (!body.email) return NextResponse.json({ error: 'missing_email' }, { status: 400 });
  try {
    const result = await hostClient.addInvestor(host_id, slug, body.email);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status === 404 ? 404 : 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string }> },
) {
  const { host_id, slug } = await params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  if (!body.email) return NextResponse.json({ error: 'missing_email' }, { status: 400 });
  try {
    const result = await hostClient.removeInvestor(host_id, slug, body.email);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status === 404 ? 404 : 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string }> },
) {
  const { host_id, slug } = await params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  if (!body.email) return NextResponse.json({ error: 'missing_email' }, { status: 400 });
  try {
    const result = await hostClient.previewInvestorLink(host_id, slug, body.email);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status === 404 ? 404 : 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
