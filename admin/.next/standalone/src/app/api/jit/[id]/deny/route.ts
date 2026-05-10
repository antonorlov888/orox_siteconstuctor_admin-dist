import { NextResponse, type NextRequest } from 'next/server';
import { requireSuperadmin } from '@/lib/grant-guard';
import { deny } from '@/lib/jit';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.deny;
  const { id } = await ctx.params;
  let body: { reason?: string } = {};
  try {
    body = (await req.json()) as { reason?: string };
  } catch {
    /* ok */
  }
  const r = await deny(id, guard.userId, body.reason);
  if (!r.ok) return NextResponse.json({ error: r.reason }, { status: 400 });
  return NextResponse.json({ ok: true });
}
