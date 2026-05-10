/**
 * v0.0.79 — admin Q&A inbox proxy.
 *
 *   GET                       → list all threads (incl. hidden) for triage.
 *   POST { questionId, body } → post an answer.
 *   PUT  { questionId, status:'hidden'|'open'|'closed' } → status change.
 *
 * Operator grants enforced via requireSiteAccess.
 */
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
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
    const result = await hostClient.listQA(host_id, slug);
    return NextResponse.json({ threads: result.threads });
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

  const body = (await req.json().catch(() => ({}))) as { questionId?: string; body?: string };
  if (!body.questionId || typeof body.questionId !== 'string') {
    return NextResponse.json({ error: 'missing_question_id' }, { status: 400 });
  }
  if (!body.body || typeof body.body !== 'string') {
    return NextResponse.json({ error: 'missing_body' }, { status: 400 });
  }
  const session = await getServerSession(authOptions).catch(() => null);
  const author = (session?.user?.email ?? undefined) as string | undefined;
  try {
    const result = await hostClient.postQAAnswer(host_id, slug, body.questionId, body.body, author);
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

  const body = (await req.json().catch(() => ({}))) as { questionId?: string; status?: string };
  if (!body.questionId) return NextResponse.json({ error: 'missing_question_id' }, { status: 400 });
  if (body.status !== 'open' && body.status !== 'hidden' && body.status !== 'closed') {
    return NextResponse.json({ error: 'invalid_status' }, { status: 400 });
  }
  try {
    const result = await hostClient.setQAStatus(host_id, slug, body.questionId, body.status);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status === 404 ? 404 : 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
