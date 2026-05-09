import { NextResponse, type NextRequest } from 'next/server';
import { requireSuperadmin } from '@/lib/grant-guard';
import { approve } from '@/lib/jit';

export const runtime = 'nodejs';

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.deny;
  const { id } = await ctx.params;
  const r = await approve(id, guard.userId);
  if (!r.ok) return NextResponse.json({ error: r.reason }, { status: 400 });
  return NextResponse.json({ ok: true });
}
