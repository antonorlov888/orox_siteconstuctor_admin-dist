/**
 * v0.0.44 — attach an FQDN to the admin control plane itself.
 *
 * Spawns the narrow root-owned wrapper at /usr/local/bin/ff-admin-attach-domain
 * via NOPASSWD sudo. The wrapper handles nginx server_name rewrite, certbot
 * --nginx, .env NEXTAUTH_URL patch, and ff-admin restart.
 *
 * Mirrors the host-side runCertbot pattern (vms/host-api/src/lib/certbot.ts):
 * --preserve-env=ADMIN_EMAIL is REQUIRED. Without it, sudo's default env_reset
 * strips the var and certbot falls back to admin@example.com which Let's
 * Encrypt rejects. v0.0.42 is the source of that lesson.
 */

import { spawn } from 'node:child_process';

const FQDN_RE =
  /^(([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)\.)+[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

export function isValidFqdn(fqdn: string): boolean {
  return FQDN_RE.test(fqdn) && fqdn.length <= 253;
}

export interface AttachAdminDomainResult {
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
}

export function attachAdminDomain(fqdn: string): Promise<AttachAdminDomainResult> {
  if (!isValidFqdn(fqdn)) {
    return Promise.resolve({
      ok: false,
      code: -1,
      stdout: '',
      stderr: `invalid_fqdn: ${fqdn}`,
    });
  }
  const adminEmail = (process.env.ADMIN_EMAIL ?? '').trim();
  return new Promise((resolve) => {
    const child = spawn(
      'sudo',
      [
        '-n',
        '--preserve-env=ADMIN_EMAIL',
        '/usr/local/bin/ff-admin-attach-domain',
        '--domain',
        fqdn,
      ],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ADMIN_EMAIL: adminEmail },
      }
    );
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (d) => out.push(Buffer.from(d)));
    child.stderr.on('data', (d) => err.push(Buffer.from(d)));
    child.on('error', (e) =>
      resolve({ ok: false, code: -1, stdout: '', stderr: e.message })
    );
    child.on('close', (code) => {
      resolve({
        ok: code === 0,
        code: code ?? -1,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
      });
    });
  });
}

/**
 * Read the current admin domain from NEXTAUTH_URL in the running env.
 * Returns null when admin is still on its self-signed bootstrap URL
 * (https://<ip>) so the UI can prompt for first-attach.
 */
export function currentAdminDomain(): { url: string; fqdn: string | null } {
  const url = (process.env.NEXTAUTH_URL ?? '').trim();
  if (!url) return { url: '', fqdn: null };
  try {
    const u = new URL(url);
    // IP-only hostnames (e.g. 94.131.82.13) are not FQDNs.
    if (/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) return { url, fqdn: null };
    return { url, fqdn: u.hostname };
  } catch {
    return { url, fqdn: null };
  }
}
