/**
 * v0.0.77 — token claim shape with embedded viewer + watermark fields.
 *
 * Verifies signStreamToken / verifyStreamToken round-trip the new
 * optional claims (`ve`, `vip`, `wm`) without breaking the pre-v0.0.77
 * shape. Tokens for non-watermarked sites must not carry these fields
 * (kept short, byte-equivalent to legacy).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

let tokenMod: typeof import('../../vms/host-api/src/lib/token');

// loadConfig caches in host-api module scope; resetModules forces a clean
// re-import every test so we don't carry leaked secrets across cases.
beforeEach(async () => {
  process.env.API_TOKEN = 'test-bearer-only-not-used-here';
  process.env.FF_TOKEN_SECRET = 'a'.repeat(64);
  process.env.FF_ALLOW_DEV_TOKEN_SECRET = '1';
  vi.resetModules();
  tokenMod = await import('../../vms/host-api/src/lib/token');
  tokenMod._resetTokenState();
});

describe('signStreamToken — viewer claims (v0.0.77)', () => {
  it('non-watermarked viewer flow omits ve/vip/wm', () => {
    const { token } = tokenMod.signStreamToken('demo', 'doc-1', 'sid-12345678', 'viewer');
    const v = tokenMod.verifyStreamToken(token, { slug: 'demo', documentId: 'doc-1' });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.claims.ve).toBeUndefined();
    expect(v.claims.vip).toBeUndefined();
    expect(v.claims.wm).toBeUndefined();
  });

  it('embeds ve/vip/wm when watermark is requested', () => {
    const { token } = tokenMod.signStreamToken('demo', 'doc-1', 'sid-12345678', 'viewer', {
      email: 'investor@fund.example',
      ipMasked: '91.234.56.x',
      watermark: 'corner',
    });
    const v = tokenMod.verifyStreamToken(token, { slug: 'demo', documentId: 'doc-1' });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.claims.ve).toBe('investor@fund.example');
    expect(v.claims.vip).toBe('91.234.56.x');
    expect(v.claims.wm).toBe('corner');
  });

  it('watermark="off" still keeps wm absent (we only embed when on)', () => {
    const { token } = tokenMod.signStreamToken('demo', 'doc-1', 'sid-12345678', 'viewer', {
      email: 'x@example',
      ipMasked: '1.2.3.x',
      watermark: 'off',
    });
    const v = tokenMod.verifyStreamToken(token, { slug: 'demo', documentId: 'doc-1' });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.claims.wm).toBeUndefined();
  });

  it('compliance mode round-trips intact', () => {
    const { token } = tokenMod.signStreamToken('demo', 'doc-1', 'sid-12345678', 'viewer', {
      email: 'audit@fund.example',
      ipMasked: '10.0.0.x',
      watermark: 'compliance',
    });
    const v = tokenMod.verifyStreamToken(token, { slug: 'demo', documentId: 'doc-1' });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.claims.wm).toBe('compliance');
  });

  it('slug binding rejects a token reused across sites', () => {
    const { token } = tokenMod.signStreamToken('siteA', 'doc-1', 'sid-12345678', 'viewer', {
      email: 'x@example', ipMasked: '1.2.3.x', watermark: 'corner',
    });
    const v = tokenMod.verifyStreamToken(token, { slug: 'siteB', documentId: 'doc-1' });
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.error).toBe('slug_mismatch');
  });

  it('document binding rejects a token reused for a different doc', () => {
    const { token } = tokenMod.signStreamToken('demo', 'doc-A', 'sid-12345678', 'viewer', {
      email: 'x@example', ipMasked: '1.2.3.x', watermark: 'corner',
    });
    const v = tokenMod.verifyStreamToken(token, { slug: 'demo', documentId: 'doc-B' });
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.error).toBe('doc_mismatch');
  });
});
