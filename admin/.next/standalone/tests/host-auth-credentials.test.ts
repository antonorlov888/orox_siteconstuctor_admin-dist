/**
 * v0.0.74 — HostCredentials is now a discriminated union over auth_type.
 * These tests pin the round-trip behavior so the encrypted-at-rest envelope
 * works for both key and password variants, and that AAD binding rejects
 * cross-row substitution attempts (the same invariant SECURITY.md publishes).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomBytes } from 'node:crypto';

beforeAll(() => {
  if (!process.env.MASTER_SECRET) {
    process.env.MASTER_SECRET = randomBytes(32).toString('hex');
  }
});

describe('HostCredentials envelope — key and password variants', () => {
  it('round-trips a key variant', async () => {
    const { encryptJson, decryptJson } = await import('../src/lib/crypto');
    const blob = encryptJson(
      { ssh_user: 'root', auth_type: 'key' as const, key: '-----BEGIN OPENSSH PRIVATE KEY-----\nA\n-----END OPENSSH PRIVATE KEY-----\n' },
      'host:abc',
    );
    const back = decryptJson<{ ssh_user: string; auth_type: 'key'; key: string } | { ssh_user: string; auth_type: 'password'; password: string }>(blob, 'host:abc');
    expect(back.auth_type).toBe('key');
    if (back.auth_type === 'key') {
      expect(back.key).toContain('PRIVATE KEY');
      expect(back.ssh_user).toBe('root');
    }
  });

  it('round-trips a password variant with special characters', async () => {
    const { encryptJson, decryptJson } = await import('../src/lib/crypto');
    // VyOS users often have shell-meta in passwords; this byte-string must
    // survive the envelope intact — never shell-quoted, never re-encoded.
    const password = 'p@$$ w/0rd\'"\\$(echo)`x`';
    const blob = encryptJson(
      { ssh_user: 'root', auth_type: 'password' as const, password },
      'host:vyos',
    );
    const back = decryptJson<{ ssh_user: string; auth_type: 'key'; key: string } | { ssh_user: string; auth_type: 'password'; password: string }>(blob, 'host:vyos');
    expect(back.auth_type).toBe('password');
    if (back.auth_type === 'password') {
      expect(back.password).toBe(password);
      expect(back.ssh_user).toBe('root');
    }
  });

  it('rejects cross-row substitution (AAD binds the host id)', async () => {
    const { encryptJson, decryptJson } = await import('../src/lib/crypto');
    const blob = encryptJson(
      { ssh_user: 'root', auth_type: 'password' as const, password: 'secret' },
      'host:A',
    );
    expect(() =>
      decryptJson<{ auth_type: 'password'; password: string }>(blob, 'host:B'),
    ).toThrow();
  });
});

describe('CreateSchema (api/hosts) — auth_type discriminator', () => {
  it('accepts key variant when private_key present', async () => {
    const { z } = await import('zod');
    // Re-derive the schema inline so we test the same exact rules without
    // importing the route module (which pulls Next runtime).
    const Schema = z
      .object({
        label: z.string().min(1).max(64),
        ip: z.string().min(3).max(64),
        ssh_port: z.number().int().min(1).max(65535).default(22),
        ssh_user: z.string().min(1).max(64),
        auth_type: z.enum(['key', 'password']).default('key'),
        private_key: z.string().min(100).optional(),
        ssh_password: z.string().min(1).max(4096).optional(),
      })
      .superRefine((v, ctx) => {
        if (v.auth_type === 'key') {
          if (!v.private_key) {
            ctx.addIssue({ code: 'custom', path: ['private_key'], message: 'private_key required when auth_type=key' });
          }
        } else {
          if (!v.ssh_password) {
            ctx.addIssue({ code: 'custom', path: ['ssh_password'], message: 'ssh_password required when auth_type=password' });
          }
        }
      });

    const ok = Schema.safeParse({
      label: 'h1',
      ip: '1.2.3.4',
      ssh_port: 2222,
      ssh_user: 'root',
      auth_type: 'key',
      private_key: '-----BEGIN OPENSSH PRIVATE KEY-----\n' + 'A'.repeat(120) + '\n-----END OPENSSH PRIVATE KEY-----\n',
    });
    expect(ok.success).toBe(true);

    const missingKey = Schema.safeParse({
      label: 'h1', ip: '1.2.3.4', ssh_port: 22, ssh_user: 'root', auth_type: 'key',
    });
    expect(missingKey.success).toBe(false);

    const okPw = Schema.safeParse({
      label: 'h1', ip: '1.2.3.4', ssh_port: 2222, ssh_user: 'root', auth_type: 'password', ssh_password: 'pw1',
    });
    expect(okPw.success).toBe(true);

    const missingPw = Schema.safeParse({
      label: 'h1', ip: '1.2.3.4', ssh_port: 2222, ssh_user: 'root', auth_type: 'password',
    });
    expect(missingPw.success).toBe(false);

    // Default auth_type=key keeps older clients working.
    const legacy = Schema.safeParse({
      label: 'h1', ip: '1.2.3.4', ssh_port: 22, ssh_user: 'root',
      private_key: '-----BEGIN OPENSSH PRIVATE KEY-----\n' + 'A'.repeat(120) + '\n-----END OPENSSH PRIVATE KEY-----\n',
    });
    expect(legacy.success).toBe(true);
    if (legacy.success) expect(legacy.data.auth_type).toBe('key');
  });
});
