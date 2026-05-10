import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { RELEASE_CUSTOMER_ID, RELEASE_TAG } from '@/lib/version';

/**
 * Stage 1: liveness probe used by the update-worker after
 * `systemctl restart ff-admin`. The worker polls this endpoint for up to
 * 60s; a 2xx response means the freshly started Next.js server is alive.
 *
 * v0.0.25 — re-audit #23: anonymous /healthz leaks topology to scanners.
 * We now require either:
 *   - X-Healthz-Token header matching FF_HEALTHZ_TOKEN env var (used by
 *     systemd ExecStartPost, ff-admin-update worker), or
 *   - localhost source (127.0.0.1 / ::1) — local probes still anonymous
 *     because nginx-front sees client-IP after the X-Real-IP rewrite.
 *
 * Operators who want full anonymous probes (e.g. Kubernetes liveness
 * with no shared secret) set FF_HEALTHZ_PUBLIC=1 to opt back in.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function tokenOk(presented: string | null): boolean {
  const expected = process.env.FF_HEALTHZ_TOKEN;
  if (!expected || !presented) return false;
  // timingSafeEqual demands matching byte length.
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function isLoopback(req: NextRequest): boolean {
  const xff = req.headers.get('x-forwarded-for');
  const realIp = req.headers.get('x-real-ip');
  const candidate = (realIp ?? xff?.split(',')[0]?.trim() ?? '').trim();
  // v0.0.29 — re-audit caught: empty-IP returned true here, which would
  // pass the loopback gate for any client that strips the header. Now
  // empty/unknown is explicitly NOT loopback.
  if (!candidate) return false;
  return candidate === '127.0.0.1' || candidate === '::1' || candidate === '::ffff:127.0.0.1';
}

export async function GET(req: NextRequest) {
  if (process.env.FF_HEALTHZ_PUBLIC === '1') {
    return NextResponse.json(
      { ok: true, ts: new Date().toISOString(), release_tag: RELEASE_TAG, release_customer_id: RELEASE_CUSTOMER_ID },
      { status: 200, headers: { 'cache-control': 'no-store' } },
    );
  }
  const presented = req.headers.get('x-healthz-token');
  if (!isLoopback(req) && !tokenOk(presented)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: { 'cache-control': 'no-store' } });
  }
  return NextResponse.json(
    { ok: true, ts: new Date().toISOString(), release_tag: RELEASE_TAG, release_customer_id: RELEASE_CUSTOMER_ID },
    { status: 200, headers: { 'cache-control': 'no-store' } },
  );
}
