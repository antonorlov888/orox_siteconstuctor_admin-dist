import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';
import { decryptJson, encryptJson } from '@/lib/crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * v0.0.74 — per-row CRUD for Phase 5.3 customer registry.
 *
 * GET    /:id          — read metadata only.
 * GET    /:id?reveal=1 — read with decrypted creds (audited).
 * PUT    /:id          — patch fields; passwords are re-encrypted with AAD = id.
 * DELETE /:id          — remove row + audit.
 */

const URL_RE = /^https?:\/\/[\w.\-]+(:\d+)?(\/[\w./\-?&=#%+]*)?$/;
const IP_RE = /^[0-9a-fA-F:.]{3,45}$/;

const PutSchema = z
  .object({
    label: z.string().trim().max(120).nullable().optional(),
    admin_vm_ip: z.string().trim().regex(IP_RE).max(45).nullable().optional(),
    host_vm_ips: z.array(z.string().regex(IP_RE).max(45)).max(32).optional(),
    web_panel_url: z.string().trim().max(512).regex(URL_RE).nullable().optional(),
    web_panel_user: z.string().trim().max(128).nullable().optional(),
    web_panel_password: z.string().max(512).nullable().optional(),
    vyos_router_url: z.string().trim().max(512).regex(URL_RE).nullable().optional(),
    vyos_user: z.string().trim().max(128).nullable().optional(),
    vyos_password: z.string().max(512).nullable().optional(),
    notes: z.string().max(4000).nullable().optional(),
  })
  .strict();

interface PanelCreds { user: string | null; password: string | null }

async function ensureSuperadmin(): Promise<{ uid: string } | NextResponse> {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }
    throw err;
  }
  return { uid };
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await ensureSuperadmin();
  if (guard instanceof NextResponse) return guard;
  const { uid } = guard;
  const { id } = await params;

  const row = await prisma.customerSite.findUnique({ where: { id } });
  if (!row) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const reveal = new URL(req.url).searchParams.get('reveal') === '1';
  let webPanelCreds: PanelCreds | null = null;
  let vyosCreds: PanelCreds | null = null;
  if (reveal) {
    if (row.encrypted_web_panel_credentials) {
      webPanelCreds = decryptJson<PanelCreds>(
        row.encrypted_web_panel_credentials,
        row.id,
        row.key_version,
      );
    }
    if (row.encrypted_vyos_credentials) {
      vyosCreds = decryptJson<PanelCreds>(
        row.encrypted_vyos_credentials,
        row.id,
        row.key_version,
      );
    }
    await audit({
      actorUserId: uid,
      ip: clientIp(req),
      action: 'customer_site.update', // reveal is observed via the chain; no separate action
      targetType: 'CustomerSite',
      targetId: row.id,
      meta: { reveal: true, customer_id: row.customer_id },
    });
  }

  return NextResponse.json({
    customer: {
      id: row.id,
      customer_id: row.customer_id,
      label: row.label,
      admin_vm_ip: row.admin_vm_ip,
      host_vm_ips: row.host_vm_ips,
      web_panel_url: row.web_panel_url,
      vyos_router_url: row.vyos_router_url,
      notes: row.notes,
      key_version: row.key_version,
      created_at: row.created_at,
      updated_at: row.updated_at,
      has_web_panel_credentials: row.encrypted_web_panel_credentials != null,
      has_vyos_credentials: row.encrypted_vyos_credentials != null,
      web_panel_credentials: webPanelCreds,
      vyos_credentials: vyosCreds,
    },
  });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await ensureSuperadmin();
  if (guard instanceof NextResponse) return guard;
  const { uid } = guard;
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const parsed = PutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const data = parsed.data;

  const row = await prisma.customerSite.findUnique({ where: { id } });
  if (!row) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  // Build the update payload — only fields the caller actually sent are touched.
  const update: Record<string, unknown> = {};
  if ('label' in data) update.label = data.label;
  if ('admin_vm_ip' in data) update.admin_vm_ip = data.admin_vm_ip;
  if ('host_vm_ips' in data) update.host_vm_ips = data.host_vm_ips;
  if ('web_panel_url' in data) update.web_panel_url = data.web_panel_url;
  if ('vyos_router_url' in data) update.vyos_router_url = data.vyos_router_url;
  if ('notes' in data) update.notes = data.notes;

  // Re-encrypt panel/VyOS creds when the caller sent ANY of (user, password).
  // Existing creds are decrypted, merged with the patch, and re-encrypted —
  // setting just `web_panel_user` doesn't blow away `web_panel_password`.
  if ('web_panel_user' in data || 'web_panel_password' in data) {
    const existing: PanelCreds = row.encrypted_web_panel_credentials
      ? decryptJson<PanelCreds>(row.encrypted_web_panel_credentials, row.id, row.key_version)
      : { user: null, password: null };
    const merged: PanelCreds = {
      user: 'web_panel_user' in data ? (data.web_panel_user ?? null) : existing.user,
      password: 'web_panel_password' in data ? (data.web_panel_password ?? null) : existing.password,
    };
    if (merged.user || merged.password) {
      update.encrypted_web_panel_credentials = encryptJson(merged, row.id, row.key_version);
    } else {
      update.encrypted_web_panel_credentials = null;
    }
  }
  if ('vyos_user' in data || 'vyos_password' in data) {
    const existing: PanelCreds = row.encrypted_vyos_credentials
      ? decryptJson<PanelCreds>(row.encrypted_vyos_credentials, row.id, row.key_version)
      : { user: null, password: null };
    const merged: PanelCreds = {
      user: 'vyos_user' in data ? (data.vyos_user ?? null) : existing.user,
      password: 'vyos_password' in data ? (data.vyos_password ?? null) : existing.password,
    };
    if (merged.user || merged.password) {
      update.encrypted_vyos_credentials = encryptJson(merged, row.id, row.key_version);
    } else {
      update.encrypted_vyos_credentials = null;
    }
  }

  const updated = await prisma.customerSite.update({ where: { id: row.id }, data: update });

  await audit({
    actorUserId: uid,
    ip: clientIp(req),
    action: 'customer_site.update',
    targetType: 'CustomerSite',
    targetId: updated.id,
    meta: {
      customer_id: updated.customer_id,
      changed: Object.keys(update),
    },
  });

  return NextResponse.json({ ok: true, id: updated.id });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await ensureSuperadmin();
  if (guard instanceof NextResponse) return guard;
  const { uid } = guard;
  const { id } = await params;

  const existing = await prisma.customerSite.findUnique({
    where: { id },
    select: { id: true, customer_id: true },
  });
  if (!existing) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  await prisma.customerSite.delete({ where: { id } });
  await audit({
    actorUserId: uid,
    ip: clientIp(req),
    action: 'customer_site.delete',
    targetType: 'CustomerSite',
    targetId: id,
    meta: { customer_id: existing.customer_id },
  });
  return NextResponse.json({ ok: true });
}
