/**
 * v0.0.34 — SSRF defense-in-depth.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Today's admin only fetches three external URLs, all operator-set
 *   via env: FF_AUDIT_SIEM_URL (audit.ts), Vault address (master-secret.ts),
 *   FF_AUDIT_WITNESS_KEY future KMS endpoints (audit-witness.ts). All
 *   tunneled host fetches go to 127.0.0.1 via SSH. There is no
 *   user-controlled URL input today.
 *
 *   This module is **defense-in-depth** for a future where (a) we add
 *   webhook-out, customer SMTP, or admin-issued probes, or (b) an
 *   attacker compromises an env var and points it at AWS metadata
 *   (169.254.169.254) or an internal RFC1918 address.
 *
 *   The guard refuses URLs that resolve to:
 *     - RFC1918 (10/8, 172.16/12, 192.168/16)
 *     - link-local (169.254/16) — blocks AWS / GCP metadata
 *     - loopback (127/8) and 0.0.0.0/8
 *     - IPv6 ::1, fc00::/7, fe80::/10
 *     - any non-FQDN
 *
 *   Apply via `await assertNotSsrf(url)` BEFORE every fetch() that takes
 *   an env-supplied or user-supplied URL.
 */

import { Resolver } from 'node:dns/promises';

const PRIVATE_V4_CIDRS: Array<[number, number]> = [
  [ipToInt('10.0.0.0')!, 8],
  [ipToInt('172.16.0.0')!, 12],
  [ipToInt('192.168.0.0')!, 16],
  [ipToInt('169.254.0.0')!, 16],
  [ipToInt('127.0.0.0')!, 8],
  [ipToInt('0.0.0.0')!, 8],
  [ipToInt('100.64.0.0')!, 10], // CGNAT
];

function ipToInt(ip: string): number | null {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1, 5).map(Number);
  if (parts.some((p) => p < 0 || p > 255)) return null;
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

function inCidr(ip: number, base: number, bits: number): boolean {
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : (~((1 << (32 - bits)) - 1)) >>> 0;
  return (ip & mask) === (base & mask);
}

function isPrivateV4(ip: string): boolean {
  const n = ipToInt(ip);
  if (n == null) return false;
  return PRIVATE_V4_CIDRS.some(([base, bits]) => inCidr(n, base, bits));
}

function isPrivateV6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  // fc00::/7 (ULA), fe80::/10 (link-local)
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true;
  }
  // IPv4-mapped (::ffff:x.x.x.x) — strip + check v4
  const v4mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (v4mapped) return isPrivateV4(v4mapped[1]!);
  return false;
}

export class SsrfRejection extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfRejection';
  }
}

/**
 * Throws SsrfRejection if the URL's hostname resolves to any private,
 * loopback, or link-local address. Resolves both A and AAAA. Allows
 * an optional explicit allowlist of hostnames (e.g., 'vault.internal'
 * for known-private targets that the operator opts in to).
 */
export async function assertNotSsrf(
  rawUrl: string,
  opts: { allowHostnames?: string[]; allowLoopback?: boolean } = {},
): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfRejection(`ssrf: not a valid URL: ${rawUrl.slice(0, 80)}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfRejection(`ssrf: protocol not allowed: ${parsed.protocol}`);
  }
  // URL.hostname keeps brackets around v6 literals — strip for parsing.
  let host = parsed.hostname.toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  if (opts.allowHostnames && opts.allowHostnames.includes(host)) return;

  // If it's already an IP literal, check directly.
  const v4 = ipToInt(host);
  if (v4 != null) {
    if (isPrivateV4(host) && !opts.allowLoopback) {
      throw new SsrfRejection(`ssrf: refusing private/link-local v4: ${host}`);
    }
    return;
  }
  if (host.includes(':')) {
    // IPv6 literal.
    if (isPrivateV6(host) && !opts.allowLoopback) {
      throw new SsrfRejection(`ssrf: refusing private/link-local v6: ${host}`);
    }
    return;
  }

  // FQDN: resolve A + AAAA. Reject if ANY answer is private.
  const resolver = new Resolver();
  const a = await resolver.resolve4(host).catch(() => [] as string[]);
  for (const ip of a) {
    if (isPrivateV4(ip) && !opts.allowLoopback) {
      throw new SsrfRejection(`ssrf: ${host} resolves to private v4 ${ip}`);
    }
  }
  const aaaa = await resolver.resolve6(host).catch(() => [] as string[]);
  for (const ip of aaaa) {
    if (isPrivateV6(ip) && !opts.allowLoopback) {
      throw new SsrfRejection(`ssrf: ${host} resolves to private v6 ${ip}`);
    }
  }
}

export const _isPrivateV4ForTest = isPrivateV4;
export const _isPrivateV6ForTest = isPrivateV6;
