import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';
import { encryptJson } from '@/lib/crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * v0.0.74 — Phase 5.3 customer connection registry CRUD.
 *
 * GET   — list all customers (metadata only; never returns decrypted creds).
 * POST  — create. Encrypts panel + VyOS creds with AAD = row.id.
 *
 * Per-row reads/writes/deletes live at /api/settings/customers/[id].
 *
 * Superadmin-only on every verb. Operators with site grants must not see
 * which customers exist — list visibility itself is sensitive.
 */

const CUSTOMER_ID_RE = /^[A-Za-zА-Яа-яЁё0-9_.\- ]{1,64}$/;
const URL_RE = /^https?:\/\/[\w.\-]+(:\d+)?(\/[\w./\-?&=#%+]*)?$/;
const IP_RE = /^[0-9a-fA-F:.]{3,45}$/;

const CreateSchema = z.object({
  customer_id: z.string().trim().min(1).max(64).regex(CUSTOMER_ID_RE, 'unsafe characters'),
  label: z.string().trim().max(120).optional(),
  admin_vm_ip: z.string().trim().regex(IP_RE).max(45).optional(),
  host_vm_ips: z.array(z.string().regex(IP_RE).max(45)).max(32).default([]),
  web_panel_url: z.string().trim().max(512).regex(URL_RE).optional(),
  web_panel_user: z.string().trim().max(128).optional(),
  web_panel_password: z.string().max(512).optional(),
  vyos_router_url: z.string().trim().max(512).regex(URL_RE).optional(),
  vyos_user: z.string().trim().max(128).optional(),
  vyos_password: z.string().max(512).optional(),
  notes: z.string().max(4000).optional(),
});

async function ensureSuperadmin(): Promise<{ uid: string } | NextResponse> {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { error: 'forbidden', detail: 'CustomerSite is superadmin-only.' },
        { status: 403 },
      );
    }
    throw err;
  }
  return { uid };
}

export async function GET() {
  const guard = await ensureSuperadmin();
  if (guard instanceof NextResponse) return guard;
  const rows = await prisma.customerSite.findMany({
    orderBy: { created_at: 'desc' },
    select: {
      id: true,
      customer_id: true,
      label: true,
      admin_vm_ip: true,
      host_vm_ips: true,
      web_panel_url: true,
      vyos_router_url: true,
      notes: true,
      key_version: true,
      created_at: true,
      updated_at: true,
      encrypted_web_panel_credentials: true,
      encrypted_vyos_credentials: true,
    },
  });
  // Strip ciphertext but expose presence flags so the UI can render lock icons.
  return NextResponse.json({
    customers: rows.map((r) => ({
      ...r,
      has_web_panel_credentials: r.encrypted_web_panel_credentials != null,
      has_vyos_credentials: r.encrypted_vyos_credentials != null,
      encrypted_web_panel_credentials: undefined,
      encrypted_vyos_credentials: undefined,
    })),
  });
}

export async function POST(req: NextRequest) {
  const guard = await ensureSuperadmin();
  if (guard instanceof NextResponse) return guard;
  const { uid } = guard;

  const body = await req.json().catch(() => null);
  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const data = parsed.data;

  // Create the row first so we can use row.id as AAD when encrypting.
  let row;
  try {
    row = await prisma.customerSite.create({
      data: {
        customer_id: data.customer_id,
        label: data.label,
        admin_vm_ip: data.admin_vm_ip,
        host_vm_ips: data.host_vm_ips,
        web_panel_url: data.web_panel_url,
        vyos_router_url: data.vyos_router_url,
        notes: data.notes,
      },
    });
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') {
      return NextResponse.json(
        { error: 'duplicate_customer_id', detail: `customer_id ${data.customer_id} already exists` },
        { status: 409 },
      );
    }
    throw err;
  }

  // Encrypt panel + VyOS creds (if provided) using row.id as AAD. We extract
  // each plaintext into a local before calling encryptJson so the AAD-binding
  // lint can statically see `row.id` as the second positional argument.
  const updates: Record<string, unknown> = {};
  if (data.web_panel_user || data.web_panel_password) {
    const plain = { user: data.web_panel_user ?? null, password: data.web_panel_password ?? null };
    updates.encrypted_web_panel_credentials = encryptJson(plain, row.id, row.key_version);
  }
  if (data.vyos_user || data.vyos_password) {
    const plain = { user: data.vyos_user ?? null, password: data.vyos_password ?? null };
    updates.encrypted_vyos_credentials = encryptJson(plain, row.id, row.key_version);
  }
  if (Object.keys(updates).length > 0) {
    row = await prisma.customerSite.update({ where: { id: row.id }, data: updates });
  }

  await audit({
    actorUserId: uid,
    ip: clientIp(req),
    action: 'customer_site.create',
    targetType: 'CustomerSite',
    targetId: row.id,
    meta: {
      customer_id: row.customer_id,
      label: row.label ?? null,
      has_web_panel: row.encrypted_web_panel_credentials != null,
      has_vyos: row.encrypted_vyos_credentials != null,
    },
  });

  return NextResponse.json({ ok: true, id: row.id, customer_id: row.customer_id }, { status: 201 });
}
