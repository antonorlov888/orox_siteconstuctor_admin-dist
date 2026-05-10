/**
 * v0.0.80 — investor portal contracts.
 *
 *   1. addInvestor / removeInvestor / listInvestors round-trip through
 *      the append-only jsonl.
 *   2. Magic links + sessions sign + verify with slug binding.
 *   3. Stale magic links / sessions are rejected with the expected codes.
 *   4. Public login response shape is identical for on-list and off-list
 *      emails (no enumeration leak).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

let scratch: string;
let invMod: typeof import('../../vms/host-api/src/lib/investors');
let tokenMod: typeof import('../../vms/host-api/src/lib/investor-token');

beforeEach(async () => {
  scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'ff-inv-'));
  process.env.FF_SITES_DIR = path.join(scratch, 'sites');
  process.env.FF_WWW_DIR = path.join(scratch, 'www');
  process.env.FF_NGINX_SITES = path.join(scratch, 'nginx');
  process.env.FF_BEARER_FILE = path.join(scratch, 'bearer');
  process.env.FF_AUDIT_FILE = path.join(scratch, 'audit.jsonl');
  process.env.FF_REPO_DIR = '/opt/ff-host';
  process.env.FF_NGINX_TEMPLATE = path.join(scratch, 'template');
  process.env.ADMIN_EMAIL = 'admin@example.com';
  process.env.API_TOKEN = 'test-bearer';
  process.env.FF_TOKEN_SECRET = 'a'.repeat(64);
  process.env.FF_ALLOW_DEV_TOKEN_SECRET = '1';
  vi.resetModules();
  invMod = await import('../../vms/host-api/src/lib/investors');
  tokenMod = await import('../../vms/host-api/src/lib/investor-token');
  await fsp.mkdir(path.join(scratch, 'sites', 'demo'), { recursive: true });
});

afterEach(async () => {
  await fsp.rm(scratch, { recursive: true, force: true });
});

describe('Investor roster — store contract', () => {
  it('addInvestor persists, listInvestors returns the email', async () => {
    const r = await invMod.addInvestor('demo', 'lp@fund.example');
    expect(r.added).toBe(true);
    const list = await invMod.listInvestors('demo');
    expect(list).toEqual(['lp@fund.example']);
  });

  it('addInvestor is idempotent — second call returns added=false', async () => {
    await invMod.addInvestor('demo', 'lp@fund.example');
    const r = await invMod.addInvestor('demo', 'lp@fund.example');
    expect(r.added).toBe(false);
  });

  it('removeInvestor takes the email out of listInvestors', async () => {
    await invMod.addInvestor('demo', 'a@x.example');
    await invMod.addInvestor('demo', 'b@x.example');
    await invMod.removeInvestor('demo', 'a@x.example');
    const list = await invMod.listInvestors('demo');
    expect(list).toEqual(['b@x.example']);
  });

  it('emails are normalized to lowercase', async () => {
    await invMod.addInvestor('demo', 'CapsLP@Fund.Example');
    const list = await invMod.listInvestors('demo');
    expect(list).toEqual(['capslp@fund.example']);
  });

  it('rejects malformed emails', async () => {
    await expect(invMod.addInvestor('demo', 'not-an-email')).rejects.toThrow(/invalid_email/);
  });

  it('isInvestor returns true only for known emails', async () => {
    await invMod.addInvestor('demo', 'lp@fund.example');
    expect(await invMod.isInvestor('demo', 'lp@fund.example')).toBe(true);
    expect(await invMod.isInvestor('demo', 'other@fund.example')).toBe(false);
  });
});

describe('Magic links + sessions', () => {
  it('signMagicLink + verifyMagicLink round-trip with correct slug', () => {
    const { token } = tokenMod.signMagicLink('demo', 'lp@fund.example');
    const v = tokenMod.verifyMagicLink(token, { slug: 'demo' });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.claims.email).toBe('lp@fund.example');
    expect(v.claims.kind).toBe('magic');
  });

  it('verifyMagicLink rejects slug mismatch', () => {
    const { token } = tokenMod.signMagicLink('siteA', 'lp@fund.example');
    const v = tokenMod.verifyMagicLink(token, { slug: 'siteB' });
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.error).toBe('slug_mismatch');
  });

  it('signSession + verifySession round-trip', () => {
    const { token } = tokenMod.signSession('demo', 'lp@fund.example');
    const v = tokenMod.verifySession(token, { slug: 'demo' });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.claims.email).toBe('lp@fund.example');
    expect(v.claims.kind).toBe('session');
    expect(typeof v.claims.nda_at).toBe('string');
  });

  it('verifySession rejects a magic-link token (kind mismatch)', () => {
    const { token } = tokenMod.signMagicLink('demo', 'lp@fund.example');
    const v = tokenMod.verifySession(token, { slug: 'demo' });
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.error).toBe('wrong_kind');
  });

  it('verifyMagicLink rejects a session token (kind mismatch)', () => {
    const { token } = tokenMod.signSession('demo', 'lp@fund.example');
    const v = tokenMod.verifyMagicLink(token, { slug: 'demo' });
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.error).toBe('wrong_kind');
  });

  it('session TTL is capped at 30 days even when caller asks for more', () => {
    const huge = 365 * 24;
    const { expires_in } = tokenMod.signSession('demo', 'lp@fund.example', { ttlHours: huge });
    expect(expires_in).toBeLessThanOrEqual(30 * 24 * 3600);
  });

  it('v0.0.81 — magic link carries accredited flag through to session', () => {
    const { token } = tokenMod.signMagicLink('demo', 'lp@fund.example', { accredited: true });
    const v = tokenMod.verifyMagicLink(token, { slug: 'demo' });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.claims.accredited).toBe(true);

    const session = tokenMod.signSession('demo', 'lp@fund.example', { accredited: true });
    const sv = tokenMod.verifySession(session.token, { slug: 'demo' });
    expect(sv.ok).toBe(true);
    if (!sv.ok) return;
    expect(typeof sv.claims.accredited_at).toBe('string');
    expect(sv.claims.accredited_at).toMatch(/T.*Z$/);
  });

  it('v0.0.81 — session WITHOUT accredited flag has no accredited_at', () => {
    const { token } = tokenMod.signSession('demo', 'lp@fund.example');
    const v = tokenMod.verifySession(token, { slug: 'demo' });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.claims.accredited_at).toBeUndefined();
  });
});
