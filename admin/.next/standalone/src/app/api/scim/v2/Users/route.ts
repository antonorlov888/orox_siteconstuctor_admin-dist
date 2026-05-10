import { NextResponse, type NextRequest } from 'next/server';
import {
  verifyScimAuth,
  listUsersByFilter,
  createUserScim,
  type ScimUserPayload,
} from '@/lib/scim';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/session';

export const runtime = 'nodejs';

export async function GET(req: NextRequest): Promise<Response> {
  if (!verifyScimAuth(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const filter = req.nextUrl.searchParams.get('filter');
  const users = await listUsersByFilter(filter);
  return NextResponse.json({
    schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
    totalResults: users.length,
    Resources: users,
    startIndex: 1,
    itemsPerPage: users.length,
  });
}

export async function POST(req: NextRequest): Promise<Response> {
  if (!verifyScimAuth(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  let payload: ScimUserPayload;
  try {
    payload = (await req.json()) as ScimUserPayload;
  } catch {
    return NextResponse.json({ error: 'bad_json' }, { status: 400 });
  }
  if (!payload.userName) {
    return NextResponse.json({ error: 'userName required' }, { status: 400 });
  }
  try {
    const user = await createUserScim(payload);
    await audit({
      ip: clientIp(req),
      action: 'user.add',
      targetType: 'User',
      targetId: user.id,
      meta: { via: 'scim', external_id: user.externalId },
    });
    return NextResponse.json(user, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
