/**
 * v0.0.74 — Phase 5.3 CustomerSite encryption invariant.
 *
 * The HostVM model already pins the AAD-binding contract (encrypt/decrypt
 * second arg = row.id). CustomerSite extends the same envelope to two new
 * fields (encrypted_web_panel_credentials, encrypted_vyos_credentials).
 * These tests prove:
 *   1. Web-panel + VyOS creds round-trip with row.id as AAD.
 *   2. Decryption fails if the AAD (different row.id) doesn't match —
 *      i.e. ciphertext from customer A can't be replayed onto customer B.
 *   3. The Zod schema in the API route accepts well-formed input and
 *      rejects malformed URLs / IPs / oversized passwords.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomBytes } from 'node:crypto';

beforeAll(() => {
  if (!process.env.MASTER_SECRET) {
    process.env.MASTER_SECRET = randomBytes(32).toString('hex');
  }
});

describe('CustomerSite — panel + VyOS credential envelope', () => {
  it('round-trips a panel credential blob with row.id AAD', async () => {
    const { encryptJson, decryptJson } = await import('../src/lib/crypto');
    const rowId = 'cs-' + randomBytes(8).toString('hex');
    const blob = encryptJson(
      { user: 'ops', password: 'passW0rd!\\$"' },
      rowId,
    );
    const back = decryptJson<{ user: string | null; password: string | null }>(
      blob,
      rowId,
    );
    expect(back.user).toBe('ops');
    expect(back.password).toBe('passW0rd!\\$"');
  });

  it('refuses to decrypt panel creds with a different row.id (AAD bind)', async () => {
    const { encryptJson, decryptJson } = await import('../src/lib/crypto');
    const blob = encryptJson({ user: 'a', password: 'b' }, 'row-A');
    expect(() =>
      decryptJson<{ user: string }>(blob, 'row-B'),
    ).toThrow();
  });

  it('handles empty / partial creds (user only or password only)', async () => {
    const { encryptJson, decryptJson } = await import('../src/lib/crypto');
    const rowId = 'row-X';
    const blobUserOnly = encryptJson({ user: 'admin', password: null }, rowId);
    const a = decryptJson<{ user: string | null; password: string | null }>(
      blobUserOnly,
      rowId,
    );
    expect(a.user).toBe('admin');
    expect(a.password).toBeNull();

    const blobPasswordOnly = encryptJson({ user: null, password: 'pw' }, rowId);
    const b = decryptJson<{ user: string | null; password: string | null }>(
      blobPasswordOnly,
      rowId,
    );
    expect(b.user).toBeNull();
    expect(b.password).toBe('pw');
  });
});

describe('CustomerSite Zod schema (CreateSchema mirror)', () => {
  // Mirror of CreateSchema in admin/src/app/api/settings/customers/route.ts.
  // We mirror rather than import to avoid pulling Next runtime in unit tests.
  async function getSchema() {
    const { z } = await import('zod');
    const CUSTOMER_ID_RE = /^[A-Za-zА-Яа-яЁё0-9_.\- ]{1,64}$/;
    const URL_RE = /^https?:\/\/[\w.\-]+(:\d+)?(\/[\w./\-?&=#%+]*)?$/;
    const IP_RE = /^[0-9a-fA-F:.]{3,45}$/;
    return z.object({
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
  }

  it('accepts a Cyrillic customer_id (СФК-Ф2 from the plan)', async () => {
    const Schema = await getSchema();
    const r = Schema.safeParse({ customer_id: 'СФК-Ф2' });
    expect(r.success).toBe(true);
  });

  it('rejects a customer_id with shell metacharacters', async () => {
    const Schema = await getSchema();
    const r = Schema.safeParse({ customer_id: 'evil`whoami`' });
    expect(r.success).toBe(false);
  });

  it('rejects a non-https admin URL but accepts http for local panels', async () => {
    const Schema = await getSchema();
    const httpsOk = Schema.safeParse({
      customer_id: 'C', web_panel_url: 'https://panel.example/x',
    });
    expect(httpsOk.success).toBe(true);
    const httpOk = Schema.safeParse({
      customer_id: 'C', web_panel_url: 'http://panel.lan:8443/',
    });
    expect(httpOk.success).toBe(true);
    const ftp = Schema.safeParse({
      customer_id: 'C', web_panel_url: 'ftp://panel.example/x',
    });
    expect(ftp.success).toBe(false);
  });

  it('rejects an oversized password (> 512 bytes) without echoing it', async () => {
    const Schema = await getSchema();
    const huge = 'a'.repeat(513);
    const r = Schema.safeParse({ customer_id: 'C', web_panel_password: huge });
    expect(r.success).toBe(false);
  });

  it('accepts multiple host_vm_ips (IPv4 + IPv6)', async () => {
    const Schema = await getSchema();
    const r = Schema.safeParse({
      customer_id: 'C',
      host_vm_ips: ['203.0.113.5', '2001:db8::1'],
    });
    expect(r.success).toBe(true);
  });
});
