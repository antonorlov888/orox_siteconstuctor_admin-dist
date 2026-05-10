/**
 * v0.1.0 — one-shot v1 → v2 rekey.
 *
 * Pre-v0.1.0 every encrypted column was wrapped under raw MASTER_SECRET. v0.1.0
 * binds the effective KEK to the active license JWT's Ed25519 signature
 * (HKDF-SHA256(license_sig, MASTER_SECRET, "ff-admin-kek-v1", 32)). On first
 * boot of v0.1.0 we walk every row whose `key_version=1` and rekey it.
 *
 * Affected columns / models:
 *   - HostVM.encrypted_credentials  (AAD = host.id)
 *   - HostVM.encrypted_api_token    (AAD = host.id)        — nullable
 *   - TwoFactorSetting.encrypted_seed (AAD = user_id)
 *   - CustomerSite.encrypted_web_panel_credentials (AAD = row.id) — nullable
 *   - CustomerSite.encrypted_vyos_credentials      (AAD = row.id) — nullable
 *
 * NOT touched:
 *   - LoginEvent.encrypted_ip — no key_version column on the row, low value
 *     (per-login client IP, not an operator credential), retained at v=1
 *     forever. ip_hash is keyed off raw MASTER_SECRET and stays unchanged.
 *
 * Ordering (per row):
 *   1. decrypt under v=1 KEK (raw MASTER_SECRET)
 *   2. re-encrypt under v=2 KEK (HKDF with current license sig)
 *   3. UPDATE row SET <column>=<new_blob>, key_version=2 WHERE id=...
 *
 * The whole batch runs inside a single transaction so a crash mid-rekey
 * leaves zero partially-migrated rows. Idempotent: re-running on an
 * already-migrated row is a cheap no-op (filtered out by `key_version=1`).
 *
 * Run modes:
 *   - At server boot via instrumentation.ts (auto, non-interactive).
 *   - Manually via `node scripts/dist/scripts/migrate-rekey-v2.js` for ops
 *     who want to verify before letting the boot path run it.
 *
 * Refuses to start if the license is missing/invalid — the v=2 KEK can't be
 * derived without it. Operator must install the license first (same gate as
 * the v0.0.99 write-paths sprint).
 */
import { PrismaClient } from '@prisma/client';
import { decrypt, encrypt } from '../src/lib/crypto';
import { loadLicenseSignature } from '../src/lib/license';
import { audit } from '../src/lib/audit';

interface RekeyReport {
  hosts_credentials: number;
  hosts_api_token: number;
  twofa_seeds: number;
  customers_web_panel: number;
  customers_vyos: number;
  total: number;
  /** Set when the audit module isn't reachable (stand-alone CLI run). */
  audit_skipped?: boolean;
}

export async function migrateRekeyV2(
  prisma: PrismaClient,
  opts: { dryRun?: boolean; logger?: (line: string) => void } = {},
): Promise<RekeyReport> {
  const log = opts.logger ?? ((l: string) => process.stdout.write(`${l}\n`));

  // Make sure the v=2 KEK is computable. This throws LicenseRequiredError
  // when the license is missing/invalid — the boot path catches it and
  // refuses to bring the server up; the manual CLI run surfaces the throw
  // with the same message. Either way we never write a half-rekeyed row.
  await loadLicenseSignature();

  const report: RekeyReport = {
    hosts_credentials: 0,
    hosts_api_token: 0,
    twofa_seeds: 0,
    customers_web_panel: 0,
    customers_vyos: 0,
    total: 0,
  };

  // Wrap the whole rekey in one Prisma interactive transaction so a crash
  // mid-flight rolls every UPDATE back. Sub-second total runtime per ~1k
  // rows on a local VM, comfortably under any timeout.
  await prisma.$transaction(async (tx) => {
    // ── HostVM ───────────────────────────────────────────────────────
    const hosts = await tx.hostVM.findMany({
      where: { key_version: 1 },
      select: {
        id: true,
        encrypted_credentials: true,
        encrypted_api_token: true,
      },
    });
    for (const host of hosts) {
      // encrypted_credentials is non-null per schema. AAD = host.id.
      const creds = decrypt(host.encrypted_credentials, host.id, 1);
      const newCreds = encrypt(creds, host.id, 2);
      report.hosts_credentials++;
      let newToken: string | null = null;
      if (host.encrypted_api_token) {
        const token = decrypt(host.encrypted_api_token, host.id, 1);
        newToken = encrypt(token, host.id, 2);
        report.hosts_api_token++;
      }
      if (!opts.dryRun) {
        await tx.hostVM.update({
          where: { id: host.id },
          data: {
            encrypted_credentials: newCreds,
            ...(newToken !== null ? { encrypted_api_token: newToken } : {}),
            key_version: 2,
          },
        });
      }
    }

    // ── TwoFactorSetting ─────────────────────────────────────────────
    const twofa = await tx.twoFactorSetting.findMany({
      where: { key_version: 1 },
      select: { user_id: true, encrypted_seed: true },
    });
    for (const row of twofa) {
      const seed = decrypt(row.encrypted_seed, row.user_id, 1);
      const newSeed = encrypt(seed, row.user_id, 2);
      report.twofa_seeds++;
      if (!opts.dryRun) {
        await tx.twoFactorSetting.update({
          where: { user_id: row.user_id },
          data: { encrypted_seed: newSeed, key_version: 2 },
        });
      }
    }

    // ── CustomerSite ─────────────────────────────────────────────────
    const customers = await tx.customerSite.findMany({
      where: { key_version: 1 },
      select: {
        id: true,
        encrypted_web_panel_credentials: true,
        encrypted_vyos_credentials: true,
      },
    });
    for (const c of customers) {
      const updates: Record<string, unknown> = {};
      if (c.encrypted_web_panel_credentials) {
        const wp = decrypt(c.encrypted_web_panel_credentials, c.id, 1);
        updates.encrypted_web_panel_credentials = encrypt(wp, c.id, 2);
        report.customers_web_panel++;
      }
      if (c.encrypted_vyos_credentials) {
        const vy = decrypt(c.encrypted_vyos_credentials, c.id, 1);
        updates.encrypted_vyos_credentials = encrypt(vy, c.id, 2);
        report.customers_vyos++;
      }
      if (!opts.dryRun && Object.keys(updates).length > 0) {
        await tx.customerSite.update({
          where: { id: c.id },
          data: { ...updates, key_version: 2 },
        });
      } else if (!opts.dryRun) {
        // No payload to rekey, but still bump the version so a future
        // migration pass doesn't waste a query on this row.
        await tx.customerSite.update({
          where: { id: c.id },
          data: { key_version: 2 },
        });
      }
    }
  });

  report.total =
    report.hosts_credentials +
    report.hosts_api_token +
    report.twofa_seeds +
    report.customers_web_panel +
    report.customers_vyos;

  log(
    `[rekey-v2] ${opts.dryRun ? 'dry-run ' : ''}done: ` +
      `hosts.creds=${report.hosts_credentials}, ` +
      `hosts.tokens=${report.hosts_api_token}, ` +
      `twofa.seeds=${report.twofa_seeds}, ` +
      `customers.wp=${report.customers_web_panel}, ` +
      `customers.vyos=${report.customers_vyos}, ` +
      `total=${report.total}`,
  );

  if (!opts.dryRun && report.total > 0) {
    try {
      await audit({
        action: 'system.rekey_v2',
        targetType: 'System',
        meta: { ...report },
      });
    } catch {
      // Audit module may not be reachable in stand-alone CLI mode (no
      // session, no req). Don't fail the rekey because of it.
      report.audit_skipped = true;
    }
  }

  return report;
}

// Manual CLI entry — `node admin/scripts/dist/scripts/migrate-rekey-v2.js`.
// Skipped when imported by instrumentation.ts.
if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  const prisma = new PrismaClient();
  migrateRekeyV2(prisma, { dryRun })
    .then(() => prisma.$disconnect())
    .catch(async (err) => {
      console.error('[rekey-v2] FAILED:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
