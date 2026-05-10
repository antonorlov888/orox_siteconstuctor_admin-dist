/**
 * Next.js instrumentation hook — runs once at server startup, before the
 * runtime accepts requests.
 *
 * v0.1.0 — license-bound KEK boot path.
 *
 *   1. Verify the active license JWT and cache its 64-byte Ed25519 signature
 *      (via lib/license.loadLicenseSignature). Without this, the v=2 KEK
 *      can't be derived and every encrypted row is unreadable.
 *   2. Run the v1 → v2 rekey migration. Idempotent — once every encrypted
 *      row is at key_version=2 the migration is a no-op (filtered out by
 *      the WHERE clause).
 *
 * If the license is missing/invalid, this throws and Next.js fails fast on
 * boot. Operator must install a valid license, restart, and the boot path
 * runs cleanly. That's intentional and matches the v0.0.99 write-paths
 * sprint policy: an admin without a license should not be able to do
 * anything meaningful — including reading existing encrypted data.
 *
 * Test mode: skipped when NEXT_RUNTIME=test or FF_SKIP_BOOT_REKEY=1 (vitest
 * doesn't talk to a real Postgres on the dev path).
 *
 * See: https://nextjs.org/docs/app/guides/instrumentation
 */
export async function register() {
  // The instrumentation hook fires for every Next.js worker (edge + node).
  // We only want this to run once per Node.js process.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.FF_SKIP_BOOT_REKEY === '1') {
    console.log('[boot] FF_SKIP_BOOT_REKEY=1 — skipping license preload + rekey.');
    return;
  }

  try {
    const { loadLicenseSignature } = await import('./lib/license');
    await loadLicenseSignature();
    console.log('[boot] license signature loaded — v=2 KEK ready.');
  } catch (err) {
    // Loud, structured, and re-thrown so Next.js prints it and exits.
    console.error('[boot] FATAL: license-bound KEK preload failed:', err);
    throw err;
  }

  try {
    const { PrismaClient } = await import('@prisma/client');
    const { migrateRekeyV2 } = await import('../scripts/migrate-rekey-v2');
    const prisma = new PrismaClient();
    try {
      const report = await migrateRekeyV2(prisma);
      if (report.total > 0) {
        console.log(`[boot] rekey-v2 migrated ${report.total} encrypted row(s) to v=2.`);
      }
    } finally {
      await prisma.$disconnect();
    }
  } catch (err) {
    // Don't fail boot on rekey if it crashes — operator can re-run the CLI
    // version manually, and the absent rekey just means encrypted reads
    // throw on hot path (which surfaces a clearer 5xx than a dead boot).
    // The license-preload step above is the real gate.
    console.error('[boot] WARNING: rekey-v2 step failed (server still booting):', err);
  }

  // Plan H — start the heartbeat scheduler. Best-effort, never crashes boot.
  try {
    const { startHeartbeatScheduler } = await import('./lib/heartbeat');
    startHeartbeatScheduler();
  } catch (err) {
    console.warn('[boot] heartbeat scheduler failed to arm (non-fatal):', err);
  }
}
