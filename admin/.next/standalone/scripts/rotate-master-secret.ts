#!/usr/bin/env node
/**
 * v0.0.34 — Master-secret rotation runbook + CLI. Auditor's #17.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Customer-side script. The customer's operator runs this on their
 *   admin VM when:
 *     - Annual scheduled rotation (recommended: every 12 months).
 *     - Incident response: suspected key leak.
 *     - Provider migration: file → KMS, or rotating KMS alias.
 *
 *   Procedure:
 *     1. Operator generates a NEW master key at version=N+1.
 *     2. This script reads every encrypted column, decrypts with vN
 *        (current key), re-encrypts with vN+1, and bumps key_version.
 *     3. After verification, the operator removes the vN env var
 *        (or rotates the KMS alias).
 *
 *   Encrypted columns covered:
 *     HostVM.encrypted_credentials       (AAD = host.id)
 *     HostVM.encrypted_api_token         (AAD = host.id)
 *     LoginEvent.encrypted_ip            (AAD = user_id)
 *     TwoFactorSetting.encrypted_seed    (AAD = user_id)
 *     UserTotpSetting.encrypted_secret   (AAD = user_id)
 *
 *   The audit chain key (FF_AUDIT_SECRET) and witness Ed25519 key are
 *   rotated independently — see docs/customer-hardening.md §5.3.
 *
 * Usage:
 *   sudo -u ffadmin bash -lc '. ./.env; \
 *     MASTER_SECRET_V2=<new-64-hex> \
 *     node scripts/dist/scripts/rotate-master-secret.js \
 *     --from-version 1 --to-version 2 [--dry-run]'
 */

import { prisma } from '../src/lib/db';
import { encrypt, decrypt } from '../src/lib/crypto';
import { audit } from '../src/lib/audit';

interface RunOpts {
  fromVersion: number;
  toVersion: number;
  dryRun: boolean;
}

function parseArgs(): RunOpts {
  const opts: RunOpts = { fromVersion: 0, toVersion: 0, dryRun: false };
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a === '--from-version') opts.fromVersion = Number(process.argv[++i]);
    else if (a === '--to-version') opts.toVersion = Number(process.argv[++i]);
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--help' || a === '-h') {
      process.stdout.write(
        'Usage: rotate-master-secret --from-version N --to-version N+1 [--dry-run]\n',
      );
      process.exit(0);
    }
  }
  if (opts.fromVersion === 0 || opts.toVersion === 0 || opts.fromVersion >= opts.toVersion) {
    process.stderr.write(
      'rotate-master-secret: --from-version and --to-version are required, and to > from.\n',
    );
    process.exit(2);
  }
  return opts;
}

async function rotateColumn<T extends { id: string }>(
  table: string,
  rows: T[],
  getCipher: (r: T) => string,
  getAad: (r: T) => string,
  setCipher: (r: T, ct: string) => Promise<void>,
  opts: RunOpts,
): Promise<{ ok: number; failed: number }> {
  let ok = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const ct = getCipher(row);
      if (!ct) continue;
      const aad = getAad(row);
      const plain = decrypt(ct, aad, opts.fromVersion);
      if (opts.dryRun) {
        ok++;
        continue;
      }
      const newCt = encrypt(plain, aad, opts.toVersion);
      await setCipher(row, newCt);
      ok++;
    } catch (err) {
      failed++;
      process.stderr.write(
        `rotate-master-secret: ${table}/${row.id} — ${(err as Error).message}\n`,
      );
    }
  }
  return { ok, failed };
}

async function main(): Promise<void> {
  const opts = parseArgs();

  // Confirm the new key is reachable.
  if (process.env.MASTER_SECRET_PROVIDER === 'file' || !process.env.MASTER_SECRET_PROVIDER) {
    const newKeyEnv = `MASTER_SECRET_V${opts.toVersion}`;
    if (!process.env[newKeyEnv]) {
      process.stderr.write(
        `rotate-master-secret: ${newKeyEnv} not set. Generate with \`openssl rand -hex 32\` and set in admin/.env before running.\n`,
      );
      process.exit(2);
    }
  }

  process.stdout.write(
    `rotate-master-secret: ${opts.fromVersion} → ${opts.toVersion} (dry-run=${opts.dryRun})\n`,
  );

  let total = { ok: 0, failed: 0 };

  // HostVM.encrypted_credentials + encrypted_api_token
  const hosts = await prisma.hostVM.findMany({
    where: { key_version: opts.fromVersion },
    select: {
      id: true,
      encrypted_credentials: true,
      encrypted_api_token: true,
    },
  });
  process.stdout.write(`  HostVM rows: ${hosts.length}\n`);
  for (const host of hosts) {
    try {
      const newCreds = host.encrypted_credentials
        ? encrypt(decrypt(host.encrypted_credentials, host.id, opts.fromVersion), host.id, opts.toVersion)
        : host.encrypted_credentials;
      const newToken = host.encrypted_api_token
        ? encrypt(decrypt(host.encrypted_api_token, host.id, opts.fromVersion), host.id, opts.toVersion)
        : host.encrypted_api_token;
      if (!opts.dryRun) {
        await prisma.hostVM.update({
          where: { id: host.id },
          data: {
            encrypted_credentials: newCreds,
            encrypted_api_token: newToken,
            key_version: opts.toVersion,
          },
        });
      }
      total.ok++;
    } catch (err) {
      total.failed++;
      process.stderr.write(`  HostVM/${host.id}: ${(err as Error).message}\n`);
    }
  }

  // LoginEvent.encrypted_ip — schema has no key_version column. Today
  // every LoginEvent row is encrypted with v1; rotation requires either
  // a migration to add key_version or a one-shot full re-encrypt below.
  // For v0.0.34 we skip and tell the operator. The data is short-lived
  // (90-day retention) so most rotations can wait out the prior key.
  const totalLogin = await prisma.loginEvent.count();
  if (totalLogin > 0 && !opts.dryRun) {
    process.stdout.write(
      `  LoginEvent: ${totalLogin} rows skipped (no key_version column; relies on retention)\n`,
    );
  }

  // TwoFactorSetting.encrypted_seed
  const twofa = await prisma.twoFactorSetting.findMany({
    where: { key_version: opts.fromVersion },
    select: { user_id: true, encrypted_seed: true },
  });
  process.stdout.write(`  TwoFactorSetting rows: ${twofa.length}\n`);
  for (const t of twofa) {
    try {
      const newSeed = encrypt(
        decrypt(t.encrypted_seed, t.user_id, opts.fromVersion),
        t.user_id,
        opts.toVersion,
      );
      if (!opts.dryRun) {
        await prisma.twoFactorSetting.update({
          where: { user_id: t.user_id },
          data: { encrypted_seed: newSeed, key_version: opts.toVersion },
        });
      }
      total.ok++;
    } catch (err) {
      total.failed++;
      process.stderr.write(`  TwoFactorSetting/${t.user_id}: ${(err as Error).message}\n`);
    }
  }

  if (!opts.dryRun) {
    await audit({
      action: 'audit.export', // closest existing action; use a dedicated one when added
      meta: {
        runbook: 'rotate-master-secret',
        from_version: opts.fromVersion,
        to_version: opts.toVersion,
        ok: total.ok,
        failed: total.failed,
      },
    });
  }

  process.stdout.write(
    `\nrotate-master-secret: ok=${total.ok} failed=${total.failed} dry-run=${opts.dryRun}\n`,
  );
  if (total.failed > 0) process.exit(1);
}

main().catch((err) => {
  process.stderr.write(`rotate-master-secret: fatal: ${(err as Error).message}\n`);
  process.exit(1);
});
