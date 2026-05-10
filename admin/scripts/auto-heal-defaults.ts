/**
 * v0.0.56 — One-shot auto-heal of host default-site state.
 *
 * Compiled to scripts/dist/scripts/auto-heal-defaults.js by tsc-scripts
 * (separate tsconfig from the Next bundle) so importing the same admin
 * libs as a runtime API route doesn't trip Turbopack's NFT tracer on
 * lazy KMS imports.
 *
 * Invoked by update-runner.sh AFTER the auto-update worker installs a
 * new release. Idempotent: re-running on a healthy host is a no-op.
 *
 * Behaviour: scan every active host VM. For each host with EXACTLY ONE
 * site, ask the host (over SSH) to backfill /etc/ff-host/default-site
 * IF NOT ALREADY SET. The if-missing mode preserves any operator's
 * manual choice.
 *
 * Multi-site hosts are skipped — operator must explicitly choose via
 * the "Set as default" button on a site row.
 *
 * Exit codes:
 *   0   done (any combination of healed / skipped / failed)
 *   1   uncaught error during enumeration (rare; logged)
 *
 * Disable with FF_DISABLE_AUTOHEAL=1 in admin/.env.
 */

import { prisma } from '../src/lib/db';
import { hostClient } from '../src/lib/host-client';
import { setHostDefaultSite } from '../src/lib/host-default-site';
import { loadLicenseSignature } from '../src/lib/license';

async function main() {
  if (process.env.FF_DISABLE_AUTOHEAL === '1') {
    console.log('[autoheal] FF_DISABLE_AUTOHEAL=1 — skipping default-site backfill.');
    return;
  }

  // v0.0.126 — autoheal is its own node process spawned by update-runner.sh,
  // so it has to derive the v=2 KEK itself. Without this, every encrypted
  // host row (SSH credentials, API token) fails to decrypt and listSites
  // throws "license signature not loaded — call loadLicenseSignature() at
  // server boot or after rotate." on every tick. Same fix the main Next.js
  // process does in src/instrumentation.ts. Idempotent and cheap.
  try {
    await loadLicenseSignature();
  } catch (err) {
    console.warn(
      `[autoheal] could not load license signature — skipping: ${(err as Error).message}`,
    );
    return;
  }

  const hosts = await prisma.hostVM.findMany({
    where: { status: 'active' },
    select: { id: true, label: true },
  });
  if (hosts.length === 0) {
    console.log('[autoheal] no active hosts; nothing to do.');
    return;
  }

  console.log(`[autoheal] scanning ${hosts.length} active host(s)...`);

  let healed = 0;
  let skipped = 0;
  let failed = 0;

  for (const host of hosts) {
    let sites: Array<{ slug: string }> = [];
    try {
      const r = await hostClient.listSites(host.id);
      sites = (r.sites ?? []) as Array<{ slug: string }>;
    } catch (err) {
      console.warn(
        `[autoheal] ${host.label}: listSites failed — ${(err as Error).message.slice(0, 200)}`,
      );
      failed++;
      continue;
    }

    if (sites.length === 0) continue;
    if (sites.length > 1) {
      // Ambiguous — operator must choose.
      skipped++;
      continue;
    }

    const slug = sites[0].slug;
    try {
      const r = await setHostDefaultSite(host.id, slug, { mode: 'if-missing' });
      if (r.code === 0 && r.skipped) {
        skipped++;
      } else if (r.code === 0) {
        healed++;
        console.log(`[autoheal] ${host.label}: default-site backfilled to "${slug}".`);
      } else {
        failed++;
        console.warn(
          `[autoheal] ${host.label}: setHostDefaultSite exit=${r.code} stderr=${r.stderr.slice(-200)}`,
        );
      }
    } catch (err) {
      failed++;
      console.warn(
        `[autoheal] ${host.label}: ${(err as Error).message.slice(0, 200)}`,
      );
    }
  }

  console.log(
    `[autoheal] done — healed=${healed} skipped=${skipped} failed=${failed}.`,
  );
}

main()
  .catch((err) => {
    console.error('[autoheal] fatal:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
