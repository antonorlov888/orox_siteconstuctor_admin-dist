import { NextResponse, type NextRequest } from 'next/server';
import { requireActor } from '@/lib/grant-guard';
import { requestApproval, type JitAction } from '@/lib/jit';

export const runtime = 'nodejs';

const ALLOWED: JitAction[] = ['site.delete', 'host.rotate_credentials', 'self-update', 'host.remove'];

export async function POST(req: NextRequest): Promise<Response> {
  const guard = await requireActor();
  if (!guard.ok) return guard.deny;
  let body: { action?: JitAction; scopeKind?: 'host' | 'site' | 'fleet'; scopeValue?: string; justification?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'bad_json' }, { status: 400 });
  }
  if (!body.action || !ALLOWED.includes(body.action))
    return NextResponse.json({ error: 'bad_action' }, { status: 400 });
  if (!body.scopeKind || !body.scopeValue)
    return NextResponse.json({ error: 'bad_scope' }, { status: 400 });
  const r = await requestApproval({
    requestedBy: guard.userId,
    scopeKind: body.scopeKind,
    scopeValue: body.scopeValue,
    action: body.action,
    justification: body.justification,
  });
  return NextResponse.json({ id: r.id });
}
