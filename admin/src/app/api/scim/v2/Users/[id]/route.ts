import { NextResponse, type NextRequest } from 'next/server';
import {
  verifyScimAuth,
  getUserScim,
  replaceUserScim,
  patchUserScim,
  deactivateUserScim,
  type ScimUserPayload,
  type ScimPatchOp,
} from '@/lib/scim';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/session';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!verifyScimAuth(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  const user = await getUserScim(id);
  if (!user) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json(user);
}

export async function PUT(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!verifyScimAuth(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  let payload: ScimUserPayload;
  try {
    payload = (await req.json()) as ScimUserPayload;
  } catch {
    return NextResponse.json({ error: 'bad_json' }, { status: 400 });
  }
  const user = await replaceUserScim(id, payload);
  if (!user) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  await audit({
    ip: clientIp(req),
    action: 'user.add', // SCIM mover; reuse closest action
    targetType: 'User',
    targetId: id,
    meta: { via: 'scim', op: 'replace' },
  });
  return NextResponse.json(user);
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!verifyScimAuth(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  let body: { Operations?: ScimPatchOp[] };
  try {
    body = (await req.json()) as { Operations?: ScimPatchOp[] };
  } catch {
    return NextResponse.json({ error: 'bad_json' }, { status: 400 });
  }
  const ops = body.Operations ?? [];
  const user = await patchUserScim(id, ops);
  if (!user) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  await audit({
    ip: clientIp(req),
    action: 'user.add',
    targetType: 'User',
    targetId: id,
    meta: { via: 'scim', op: 'patch', ops_count: ops.length },
  });
  return NextResponse.json(user);
}

export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!verifyScimAuth(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  const ok = await deactivateUserScim(id);
  if (!ok) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  await audit({
    ip: clientIp(req),
    action: 'user.remove',
    targetType: 'User',
    targetId: id,
    meta: { via: 'scim', soft_delete: true },
  });
  return new NextResponse(null, { status: 204 });
}
