import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * v0.0.14 — GET / PUT /api/settings/branding
 *
 * GET: any signed-in admin can read (the UI surfaces product_name +
 *      primary_color on every page, so everyone needs read).
 * PUT: superadmin-only. Writes the single AppSettings row.
 */

const CSS_COLOR_RE = /^#[0-9a-fA-F]{3,8}$|^rgb\(|^rgba\(|^hsl\(|^hsla\(/;
// v0.0.48 — favicon is a data URI: data:image/<svg+xml|png|x-icon|jpeg>;base64,<...>
// Cap the whole string at 64KB so a hostile upload can't bloat the AppSettings row.
const FAVICON_DATA_URI_RE =
  /^data:image\/(svg\+xml|png|x-icon|vnd\.microsoft\.icon|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const FAVICON_MAX_LEN = 64 * 1024;

const PutSchema = z.object({
  product_name: z.string().trim().min(1).max(80),
  primary_color: z.string().trim().min(3).max(40).regex(CSS_COLOR_RE, 'must be a CSS color'),
  login_tagline: z.string().trim().max(200).nullable().optional(),
  favicon_data_uri: z
    .string()
    .max(FAVICON_MAX_LEN, `favicon must be <= ${FAVICON_MAX_LEN} bytes`)
    .regex(FAVICON_DATA_URI_RE, 'favicon must be a data:image/<...>;base64,... URI')
    .nullable()
    .optional(),
});

export async function GET() {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const row = await prisma.appSettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, updated_at: new Date() },
    select: {
      product_name: true,
      primary_color: true,
      login_tagline: true,
      favicon_data_uri: true,
      updated_at: true,
    },
  });
  return NextResponse.json(row);
}

export async function PUT(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { error: 'forbidden', detail: 'Only superadmins can edit branding.' },
        { status: 403 },
      );
    }
    throw err;
  }

  const body = await req.json().catch(() => null);
  const parsed = PutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const data = parsed.data;

  const row = await prisma.appSettings.upsert({
    where: { id: 1 },
    update: {
      product_name: data.product_name,
      primary_color: data.primary_color,
      login_tagline: data.login_tagline ?? null,
      favicon_data_uri: data.favicon_data_uri ?? null,
    },
    create: {
      id: 1,
      product_name: data.product_name,
      primary_color: data.primary_color,
      login_tagline: data.login_tagline ?? null,
      favicon_data_uri: data.favicon_data_uri ?? null,
      updated_at: new Date(),
    },
    select: {
      product_name: true,
      primary_color: true,
      login_tagline: true,
      favicon_data_uri: true,
      updated_at: true,
    },
  });

  await audit({
    actorUserId: uid,
    ip: clientIp(req) ?? null,
    action: 'branding.update',
    meta: {
      product_name: row.product_name,
      primary_color: row.primary_color,
      login_tagline_set: row.login_tagline !== null,
      favicon_set: row.favicon_data_uri !== null,
    },
  });

  return NextResponse.json(row);
}
