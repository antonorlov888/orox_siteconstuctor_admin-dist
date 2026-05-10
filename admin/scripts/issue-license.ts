#!/usr/bin/env node
/**
 * Issue a commercial license JWT for a customer.
 *
 * Usage:
 *   FF_LICENSE_PRIVATE_KEY_FILE=~/.orox/license-signing.key \
 *     npx ts-node --project tsconfig.scripts.json --transpile-only \
 *     scripts/issue-license.ts \
 *       --customer-id acme-capital \
 *       --customer-name "Acme Capital LP" \
 *       --max-hosts 5 \
 *       --max-admin-users 3 \
 *       --support-tier standard \
 *       --features rbac,audit-export,custom-branding \
 *       --expires 2027-04-23
 *
 * Output is written to stdout as the signed JWT. The whole stdout content
 * IS the license key — copy-paste into the customer welcome pack.
 *
 * The private key is Ed25519 in PKCS8 PEM format. Generate once with:
 *
 *   openssl genpkey -algorithm ed25519 -out ~/.orox/license-signing.key
 *   openssl pkey -in ~/.orox/license-signing.key -pubout \
 *     -out ~/.orox/license-signing.pub
 *
 * The .pub file contents go into:
 *   1. The GitHub secret LICENSE_PUBLIC_KEY on the dev repo (used by
 *      release.yml to inject into admin/src/lib/license.ts at build time).
 *   2. docs/LICENSING.md (reference, so operators can double-check).
 *
 * The .key file NEVER leaves the offline vault. This script reads it from
 * FF_LICENSE_PRIVATE_KEY_FILE so you can keep the key on a YubiKey or
 * air-gapped laptop and feed it via symlink or transient mount only.
 */

import { SignJWT, importPKCS8 } from 'jose';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const ISSUER = 'orox-admin-licensor';
const AUDIENCE = 'orox-admin';
const ALG = 'EdDSA';

interface Args {
  customerId: string;
  customerName: string;
  maxHosts: number;
  maxAdminUsers: number;
  supportTier: 'none' | 'standard' | 'premium';
  features: string[];
  expires: Date;
  licenseId: string;
}

function die(msg: string): never {
  process.stderr.write(`issue-license: ${msg}\n`);
  process.exit(2);
}

function parseArgs(): Args {
  const raw = process.argv.slice(2);
  const map = new Map<string, string>();
  for (let i = 0; i < raw.length; i += 2) {
    const k = raw[i];
    const v = raw[i + 1];
    if (!k || !k.startsWith('--') || v === undefined) die(`bad flag at ${k}`);
    map.set(k.slice(2), v);
  }

  const customerId = map.get('customer-id') ?? die('--customer-id is required');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(customerId)) {
    die('--customer-id must be kebab-case');
  }
  const customerName = map.get('customer-name') ?? die('--customer-name is required');
  const maxHosts = Number(map.get('max-hosts') ?? die('--max-hosts is required'));
  const maxAdminUsers = Number(
    map.get('max-admin-users') ?? die('--max-admin-users is required')
  );
  if (!Number.isInteger(maxHosts) || maxHosts < 1) die('--max-hosts must be a positive integer');
  if (!Number.isInteger(maxAdminUsers) || maxAdminUsers < 1) {
    die('--max-admin-users must be a positive integer');
  }
  const supportTier = (map.get('support-tier') ?? 'none') as Args['supportTier'];
  if (!['none', 'standard', 'premium'].includes(supportTier)) {
    die('--support-tier must be one of none|standard|premium');
  }
  const features = (map.get('features') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  // Guard against invented feature flags — the app only honours this list.
  const KNOWN = new Set(['rbac', 'audit-export', 'custom-branding', 'sso-saml', 'air-gap-install']);
  for (const f of features) {
    if (!KNOWN.has(f)) die(`unknown feature "${f}" — update KNOWN in issue-license.ts before using it`);
  }
  const expiresRaw = map.get('expires') ?? die('--expires is required (YYYY-MM-DD)');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresRaw)) die('--expires must be YYYY-MM-DD');
  const expires = new Date(`${expiresRaw}T23:59:59Z`);
  if (Number.isNaN(expires.getTime())) die('--expires is not a valid date');
  if (expires.getTime() < Date.now()) die('--expires is in the past');
  const licenseId = map.get('license-id') ?? `LIC-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8)}`;

  return { customerId, customerName, maxHosts, maxAdminUsers, supportTier, features, expires, licenseId };
}

async function main() {
  const args = parseArgs();

  const keyFile = process.env.FF_LICENSE_PRIVATE_KEY_FILE;
  if (!keyFile) die('FF_LICENSE_PRIVATE_KEY_FILE env var must point to the Ed25519 private key PEM');
  let pem: string;
  try {
    pem = readFileSync(keyFile, 'utf8');
  } catch (err) {
    die(`cannot read private key: ${(err as Error).message}`);
  }
  if (!pem.includes('-----BEGIN PRIVATE KEY-----')) {
    die('private key file is not a PKCS8 PEM (expected -----BEGIN PRIVATE KEY-----)');
  }
  const pk = await importPKCS8(pem, ALG);

  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = Math.floor(args.expires.getTime() / 1000);

  const jwt = await new SignJWT({
    license_id: args.licenseId,
    customer_name: args.customerName,
    max_hosts: args.maxHosts,
    max_admin_users: args.maxAdminUsers,
    features: args.features,
    support_tier: args.supportTier,
  })
    .setProtectedHeader({ alg: ALG, typ: 'JWT' })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject(`customer:${args.customerId}`)
    .setIssuedAt(nowSec)
    .setExpirationTime(expSec)
    .sign(pk);

  // Emit the license to stdout — the entire line is the key. Human-readable
  // summary goes to stderr so `... > license.jwt` captures only the JWT.
  process.stderr.write(
    JSON.stringify(
      {
        license_id: args.licenseId,
        customer_id: args.customerId,
        customer_name: args.customerName,
        max_hosts: args.maxHosts,
        max_admin_users: args.maxAdminUsers,
        support_tier: args.supportTier,
        features: args.features,
        issued_at: new Date(nowSec * 1000).toISOString(),
        expires_at: args.expires.toISOString(),
        length_chars: jwt.length,
      },
      null,
      2
    ) + '\n'
  );
  process.stdout.write(jwt + '\n');
}

main().catch((err) => {
  process.stderr.write(`issue-license: ${err.stack ?? err}\n`);
  process.exit(1);
});
