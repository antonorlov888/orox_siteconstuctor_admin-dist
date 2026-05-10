/**
 * v0.0.77 — watermark module contract tests.
 *
 * Verifies the pure helpers (caption formatting, IP masking, viewer hash,
 * cache path layout) without invoking ImageMagick. The actual
 * `convert`-based composite is exercised in CI on a Linux runner where
 * ImageMagick is installed; on Windows dev boxes we skip the spawn.
 */
import { describe, it, expect } from 'vitest';
import {
  captionFor,
  maskIp,
  viewerHash,
  watermarkCachePath,
  type WatermarkSpec,
} from '../../vms/host-api/src/lib/watermark';

const sample: WatermarkSpec = {
  email: 'investor@fund.example',
  ipMasked: '91.234.56.x',
  ts: '2026-05-09T12:34:56.789Z',
  mode: 'corner',
};

describe('watermark — pure helpers', () => {
  it('captionFor formats email · timestamp · masked IP', () => {
    const c = captionFor(sample);
    expect(c).toContain('investor@fund.example');
    expect(c).toContain('91.234.56.x');
    expect(c).toContain('UTC');
    // No millisecond noise leaks into the visible caption.
    expect(c).not.toContain('.789');
  });

  it('viewerHash is deterministic for the same (email, ip, mode) tuple', () => {
    expect(viewerHash(sample)).toBe(viewerHash({ ...sample }));
  });

  it('viewerHash differs across modes — corner vs compliance must not collide', () => {
    const a = viewerHash({ ...sample, mode: 'corner' });
    const b = viewerHash({ ...sample, mode: 'compliance' });
    expect(a).not.toBe(b);
  });

  it('viewerHash differs across emails — two LPs cannot share the cache', () => {
    const a = viewerHash({ ...sample, email: 'a@example' });
    const b = viewerHash({ ...sample, email: 'b@example' });
    expect(a).not.toBe(b);
  });

  it('viewerHash is 16 hex chars (path-safe, low collision risk)', () => {
    const h = viewerHash(sample);
    expect(h).toMatch(/^[0-9a-f]{16}$/);
  });

  // v0.0.108 — operator-facing surfaces now keep the full IP. maskIp is a
  // sanitiser only (strips ::ffff: dual-stack prefix, falls back to
  // 'unknown' on null/undefined input). See vms/host-api/src/lib/watermark.ts
  // for the rationale.
  it('maskIp returns IPv4 unchanged', () => {
    expect(maskIp('91.234.56.78')).toBe('91.234.56.78');
  });

  it('maskIp strips ::ffff: prefix (Fastify dual-stack quirk)', () => {
    expect(maskIp('::ffff:1.2.3.4')).toBe('1.2.3.4');
  });

  it('maskIp returns IPv6 unchanged', () => {
    const m = maskIp('2001:db8::1234:5678:9abc');
    expect(m).toBe('2001:db8::1234:5678:9abc');
  });

  it('maskIp returns "unknown" only for null/undefined/empty input', () => {
    expect(maskIp(undefined)).toBe('unknown');
    expect(maskIp('')).toBe('unknown');
    // Garbage strings pass through unchanged — the layer above is the
    // boundary that should reject them; this helper is just a
    // sanitiser on the trusted req.ip path.
    expect(maskIp('not-an-ip')).toBe('not-an-ip');
  });

  it('watermarkCachePath sits under .pages/wm/<viewerHash>/', () => {
    const p = watermarkCachePath('/var/sites/demo/documents', 'doc-123', 7, 'abcdef0123456789');
    // Use forward-slash so the test passes on Windows + Linux.
    const norm = p.replace(/\\/g, '/');
    expect(norm).toBe('/var/sites/demo/documents/doc-123.pages/wm/abcdef0123456789/7.png');
  });
});

describe('watermark — caption boundary cases', () => {
  it('compliance and corner produce the same caption (mode only differs in placement)', () => {
    const a = captionFor({ ...sample, mode: 'corner' });
    const b = captionFor({ ...sample, mode: 'compliance' });
    expect(a).toBe(b);
  });

  it('caption survives a long email without truncating (host-api does not pre-trim)', () => {
    const long = 'compliance-officer-with-very-long-handle@some.fund.management.example.com';
    const c = captionFor({ ...sample, email: long });
    expect(c).toContain(long);
  });
});
