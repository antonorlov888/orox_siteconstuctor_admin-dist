import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { LicenseRequiredError, requireFeature } from '@/lib/license';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LOGIN_ACTIONS = [
  'login',
  'logout',
  'login_failed',
  '2fa.enroll',
  '2fa.challenge_sent',
  '2fa.verify_failed',
  '2fa.verify_ok',
  '2fa.disabled',
];

/**
 * v0.0.13 — GET /api/audit/export
 *
 * Returns the full audit log as CSV (RFC 4180). Gated on the
 * `audit-export` feature flag on the customer's license — attempting
 * without it returns HTTP 402 `feature_not_licensed`.
 *
 * Query string:
 *   filter=logins  — narrow to login / 2FA lifecycle events (same
 *                    filter as the HTML /audit view)
 *   filter=all     — every event (default)
 *   since=<ISO>    — only events with created_at >= this (optional)
 *   until=<ISO>    — only events with created_at <  this (optional)
 *   limit=<n>      — cap rows (default 100_000, max 500_000)
 *
 * The export itself writes an `audit.export` row so operators can
 * audit-trail the auditor.
 */
export async function GET(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  try {
    await requireFeature('audit-export');
  } catch (err) {
    if (err instanceof LicenseRequiredError) {
      return NextResponse.json(
        { error: err.code, detail: err.message },
        { status: 402 },
      );
    }
    throw err;
  }

  const { searchParams } = new URL(req.url);
  const filter = searchParams.get('filter') === 'logins' ? 'logins' : 'all';
  const since = parseDate(searchParams.get('since'));
  const until = parseDate(searchParams.get('until'));
  const limit = clampLimit(searchParams.get('limit'));

  const where: Record<string, unknown> = {};
  if (filter === 'logins') where.action = { in: LOGIN_ACTIONS };
  if (since || until) {
    where.created_at = {
      ...(since ? { gte: since } : {}),
      ...(until ? { lt: until } : {}),
    };
  }

  const events = await prisma.auditEvent.findMany({
    where,
    orderBy: { created_at: 'desc' },
    take: limit,
    include: { actor: { select: { email: true } } },
  });

  // Write export audit event with the query shape so future investigators
  // can see exactly what was exported.
  await audit({
    actorUserId: uid,
    ip: clientIp(req) ?? null,
    action: 'audit.export',
    meta: {
      filter,
      since: since?.toISOString() ?? null,
      until: until?.toISOString() ?? null,
      limit,
      rows: events.length,
    },
  });

  const header = [
    'created_at',
    'actor_email',
    'actor_id',
    'ip',
    'action',
    'target_type',
    'target_id',
    'meta_json',
  ];
  const rows = events.map((e) => [
    e.created_at.toISOString(),
    e.actor?.email ?? '',
    e.actor_user_id ?? '',
    e.ip ?? '',
    e.action,
    e.target_type ?? '',
    e.target_id ?? '',
    e.meta_json ? JSON.stringify(e.meta_json) : '',
  ]);
  const body =
    [header, ...rows].map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n';

  const filename = `audit-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}${filter === 'logins' ? '-logins' : ''}.csv`;
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store, max-age=0',
    },
  });
}

function parseDate(s: string | null): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function clampLimit(s: string | null): number {
  const n = Number.parseInt(s ?? '', 10);
  if (!Number.isFinite(n) || n <= 0) return 100_000;
  return Math.min(n, 500_000);
}

/**
 * RFC 4180 CSV field escape. Wraps in double quotes if the field contains
 * a comma, a double quote, a CR, or an LF; doubles internal quotes.
 */
function csvField(v: string): string {
  if (/[",\r\n]/.test(v)) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}
