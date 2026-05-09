#!/usr/bin/env node
/**
 * v0.0.31 — Operator CLI for verifying the AuditEvent HMAC chain.
 *
 *   sudo -u ffadmin bash -lc '. ./.env; node scripts/dist/scripts/audit-verify.js'
 *
 * Exit codes:
 *   0  chain valid
 *   1  one or more failures (see stdout report)
 *   2  config error (missing FF_AUDIT_SECRET, DB unreachable, etc.)
 *
 * What it proves to a reviewer:
 *   - No row was UPDATEd (mac would no longer match line_canonical).
 *   - No row was DELETEd between two existing rows (chain_seq gap).
 *   - The chain is anchored to FF_AUDIT_SECRET, which lives in admin/.env
 *     (file-mode 0640, owned by ffadmin) — not in the DATABASE_URL scope.
 *
 * What it does NOT prove:
 *   - That a row wasn't APPENDED with a forged secret. Mitigation: the SIEM
 *     forwarder writes every row to an off-system store in real time; the
 *     SIEM copy is the independent witness. Configure FF_AUDIT_SIEM_URL.
 */

import { readFileSync } from 'node:fs';
import { verifyAuditChain } from '../src/lib/audit-verify';

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  let fromSeq: bigint | undefined;
  let limit: number | undefined;
  let verbose = false;
  let witnessPubPath: string | undefined;
  let requireWitness = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--from-seq') {
      fromSeq = BigInt(argv[++i]);
    } else if (a === '--limit') {
      limit = Number(argv[++i]);
    } else if (a === '--witness-pub') {
      witnessPubPath = argv[++i];
    } else if (a === '--require-witness') {
      requireWitness = true;
    } else if (a === '--verbose' || a === '-v') {
      verbose = true;
    } else if (a === '--help' || a === '-h') {
      process.stdout.write(
        [
          'Usage: audit-verify [--from-seq N] [--limit N]',
          '                   [--witness-pub PATH] [--require-witness] [-v]',
          '',
          'Walks AuditEvent in chain_seq order and re-derives every HMAC.',
          'When --witness-pub is given, also verifies each row\'s Ed25519',
          'witness signature against that public key. --require-witness',
          'fails the run if any row is unsigned (sealed-mode audit).',
          '',
          'Reads FF_AUDIT_SECRET from env. Exits 0 on success, 1 on tamper,',
          '2 on config error.',
          '',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      process.stderr.write(`audit-verify: unknown arg: ${a}\n`);
      process.exit(2);
    }
  }

  if (!process.env.FF_AUDIT_SECRET || process.env.FF_AUDIT_SECRET.trim() === '') {
    process.stderr.write(
      'audit-verify: FF_AUDIT_SECRET not set. Source admin/.env first.\n',
    );
    process.exit(2);
  }

  let witnessPublicKeyPem: string | undefined;
  if (witnessPubPath) {
    try {
      witnessPublicKeyPem = readFileSync(witnessPubPath, 'utf8');
    } catch (err) {
      process.stderr.write(
        `audit-verify: cannot read --witness-pub ${witnessPubPath}: ${(err as Error).message}\n`,
      );
      process.exit(2);
    }
  }

  const report = await verifyAuditChain({
    fromSeq,
    limit,
    witnessPublicKeyPem,
    requireWitness,
  });
  const summary = {
    ok: report.ok,
    total: report.total,
    verified: report.verified,
    legacy_unverifiable: report.legacyUnverifiable,
    witness_signed: report.witnessSigned,
    witness_unsigned: report.witnessUnsigned,
    witness_failed: report.witnessFailed,
    failures: report.failures.length,
    first_failure: report.firstFailure,
  };
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');

  if (verbose && report.failures.length > 0) {
    process.stdout.write('\nAll failures:\n');
    for (const f of report.failures) {
      process.stdout.write(`  seq=${f.chain_seq} id=${f.id} reason=${f.reason}\n`);
    }
  }

  if (!report.ok) {
    process.stderr.write(
      '\naudit-verify: CHAIN INVALID — investigate immediately.\n' +
        '  - Inspect the off-system SIEM copy (FF_AUDIT_SIEM_URL) for the\n' +
        '    rows around the first failing chain_seq.\n' +
        '  - Compare with the most recent pg_dump backup.\n' +
        '  - Treat as a security incident: see security@nexaxt.com runbook.\n',
    );
    process.exit(1);
  }

  process.stdout.write('\naudit-verify: chain OK\n');
  process.exit(0);
}

main().catch((err) => {
  process.stderr.write(`audit-verify: fatal: ${(err as Error).message}\n`);
  process.exit(2);
});
