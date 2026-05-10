import { NextResponse, type NextRequest } from 'next/server';
import { RELEASE_CUSTOMER_ID, RELEASE_TAG } from '@/lib/version';

/**
 * v0.0.34 — global request middleware.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   This middleware runs on the customer's admin VM. The vendor
 *   (NexaXT) does not host customer admins; settings (FF_FREEZE,
 *   IP allowlist, CSRF token) are configured by the customer's
 *   operator. See docs/SHARED_RESPONSIBILITY.md.
 *
 * Responsibilities:
 *   - FF_FREEZE=1 read-only freeze (#37 sealed-mode incident response):
 *     unsafe HTTP methods on /api/* return 503 retry-after.
 *   - IP allowlist (#9): if FF_ADMIN_ALLOWED_CIDRS is set, requests
 *     from outside the listed CIDR(s) are 403'd at the edge before
 *     the route handler runs. Comma-separated list.
 *   - CSRF double-submit cookie check (#21): every unsafe method on
 *     /api/* must carry x-csrf-token header matching the
 *     ff_csrf cookie. /api/auth/* is exempted (NextAuth + login flow
 *     mint the cookie). On a fresh GET, we set/refresh the cookie.
 *   - Strict CSP nonce (#20): generate a per-request nonce, attach
 *     in a response header, and rewrite Content-Security-Policy to
 *     replace 'unsafe-inline' on script-src with the nonce.
 */

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function ipFromRequest(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0]!.trim();
  const cf = req.headers.get('cf-connecting-ip');
  if (cf) return cf.trim();
  return req.headers.get('x-real-ip') ?? '0.0.0.0';
}

function ipInCidr(ip: string, cidr: string): boolean {
  const slash = cidr.indexOf('/');
  if (slash < 0) return ip === cidr;
  const net = cidr.slice(0, slash);
  const bits = Number(cidr.slice(slash + 1));
  if (!Number.isFinite(bits)) return false;
  // Only IPv4 — keep middleware light. IPv6 allowlist can be added later.
  const a = ipToInt(ip);
  const b = ipToInt(net);
  if (a == null || b == null) return false;
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : (~((1 << (32 - bits)) - 1)) >>> 0;
  return (a & mask) === (b & mask);
}

function ipToInt(ip: string): number | null {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1, 5).map(Number);
  if (parts.some((p) => p < 0 || p > 255)) return null;
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

function generateNonce(): string {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return Buffer.from(arr).toString('base64');
}

export function middleware(req: NextRequest) {
  const url = req.nextUrl;
  const method = req.method.toUpperCase();
  const isApi = url.pathname.startsWith('/api/');
  const isAuthApi = url.pathname.startsWith('/api/auth/');

  // 1. IP allowlist (applied to everything, not just /api).
  const allowed = (process.env.FF_ADMIN_ALLOWED_CIDRS ?? '').trim();
  if (allowed) {
    const ip = ipFromRequest(req);
    const cidrs = allowed.split(',').map((s) => s.trim()).filter(Boolean);
    const hit = cidrs.some((c) => ipInCidr(ip, c));
    if (!hit) {
      return NextResponse.json({ error: 'ip_forbidden' }, { status: 403 });
    }
  }

  // 2. FF_FREEZE — refuse unsafe methods on /api/*.
  if (process.env.FF_FREEZE === '1' && isApi && UNSAFE_METHODS.has(method)) {
    return NextResponse.json(
      {
        error: 'frozen',
        message:
          'admin is in read-only freeze mode (FF_FREEZE=1). State-changing operations refused.',
      },
      { status: 503, headers: { 'retry-after': '60' } },
    );
  }

  // 3. CSRF double-submit on /api/* unsafe methods (skip auth flows).
  // v0.x — default flipped ON. The front-end fetch wrapper now mints +
  // copies the cookie value into x-csrf-token on every unsafe call, so
  // operators get the protection by default. An operator who hits a
  // legacy integration that can't carry the header may set
  // FF_REQUIRE_CSRF=0 to opt out for that deployment.
  if (
    process.env.FF_REQUIRE_CSRF !== '0' &&
    isApi &&
    !isAuthApi &&
    UNSAFE_METHODS.has(method)
  ) {
    const cookie = req.cookies.get('ff_csrf')?.value;
    const header = req.headers.get('x-csrf-token');
    if (!cookie || !header || cookie !== header) {
      return NextResponse.json({ error: 'csrf_token_missing' }, { status: 403 });
    }
  }

  // 4. CSP nonce + ensure CSRF cookie is set on safe responses.
  const nonce = generateNonce();
  const res = NextResponse.next({
    request: { headers: new Headers(req.headers) },
  });
  res.headers.set('x-csp-nonce', nonce);
  // v0.1.0 (Plan C) — every response carries the per-customer build tag so a
  // captured network trace identifies the source install. Cheap to emit, no
  // privacy leak (the customer is the licensee, not the visitor).
  res.headers.set('x-build-tag', `${RELEASE_TAG}/${RELEASE_CUSTOMER_ID}`);

  // Tighten CSP at the response edge: replace 'unsafe-inline' on
  // script-src with this request's nonce. Keeps style-src lenient
  // because styled-jsx still emits inline <style>.
  const baseCsp = res.headers.get('content-security-policy');
  if (baseCsp && baseCsp.includes("'unsafe-inline'")) {
    const tightened = baseCsp.replace(
      /script-src 'self' 'unsafe-inline'/,
      `script-src 'self' 'nonce-${nonce}'`,
    );
    res.headers.set('content-security-policy', tightened);
  }

  // Mint a CSRF cookie if missing. Double-submit pattern: front-end
  // reads the cookie value via JS and copies into x-csrf-token header
  // on POST. Cookie is httpOnly=false so it can be read.
  if (!req.cookies.get('ff_csrf')) {
    const token = generateNonce() + generateNonce();
    res.cookies.set({
      name: 'ff_csrf',
      value: token,
      httpOnly: false,
      secure: true,
      sameSite: 'strict',
      path: '/',
      maxAge: 60 * 60 * 8,
    });
  }

  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
