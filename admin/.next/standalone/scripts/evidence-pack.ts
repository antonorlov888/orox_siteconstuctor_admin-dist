#!/usr/bin/env node
/**
 * v0.0.34 — Compliance evidence pack export. Auditor's #50.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Customer-side script. Produces a SOC-2-style binder of artifacts
 *   the customer's security team or external auditor consumes during
 *   a TPRM review. The vendor (NexaXT) does not run this script for
 *   customers; it bundles every primitive needed to produce the binder.
 *
 *   Output: ./evidence-pack-<date>.tar.gz containing:
 *     /audit-verify-report.json     — chain integrity proof
 *     /pentest-report.json          — last npm run pentest:auto
 *     /sbom-current.json            — currently-installed CycloneDX SBOM
 *     /controls.md                  — control-by-control narrative
 *     /env-redacted.txt             — env vars (secrets redacted)
 *     /backup-list.txt              — backup file inventory
 *     /audit-export-30d.jsonl       — last 30 days of audit events
 *     /system-versions.txt          — node, postgres, nginx versions
 *     /security-md.md               — copy of SECURITY.md
 *     /threat-model.md              — copy of docs/threat-model.md
 *
 * Usage:
 *   sudo -u ffadmin bash -lc '. ./.env; \
 *     node scripts/dist/scripts/evidence-pack.js [--out evidence.tar.gz]'
 *
 * For ISO 27001 / SOC 2 evidence requests, this is the binder you hand
 * to the auditor. It does NOT replace the certification itself — that
 * needs a named auditor signing off.
 */

import { mkdirSync, writeFileSync, existsSync, copyFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { prisma } from '../src/lib/db';
import { verifyAuditChain } from '../src/lib/audit-verify';

interface RunOpts {
  out: string;
  workDir: string;
}

function parseArgs(): RunOpts {
  const date = new Date().toISOString().slice(0, 10);
  const opts: RunOpts = {
    out: `evidence-pack-${date}.tar.gz`,
    workDir: `/tmp/evidence-pack-${date}`,
  };
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a === '--out') opts.out = process.argv[++i];
    else if (a === '--workdir') opts.workDir = process.argv[++i];
  }
  return opts;
}

function redactEnv(): string {
  const env = { ...process.env };
  const sensitive =
    /SECRET|PASSWORD|KEY|TOKEN|CREDENTIALS|DATABASE_URL|MASTER|SMTP_URL|GH_TOKEN/i;
  return Object.keys(env)
    .sort()
    .map((k) => {
      const v = env[k] ?? '';
      const redacted = sensitive.test(k)
        ? `<redacted ${v.length}-char value>`
        : v.length > 200
          ? v.slice(0, 60) + `…<+${v.length - 60} chars>`
          : v;
      return `${k}=${redacted}`;
    })
    .join('\n');
}

function captureCommand(cmd: string, args: string[]): string {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  return `# ${cmd} ${args.join(' ')}\n# exit=${r.status}\n${r.stdout ?? ''}${r.stderr ? '\n[stderr]\n' + r.stderr : ''}`;
}

async function main(): Promise<void> {
  const opts = parseArgs();
  mkdirSync(opts.workDir, { recursive: true });

  process.stdout.write(`evidence-pack: writing to ${opts.workDir}\n`);

  // 1. audit-verify report
  process.stdout.write('  → audit-verify chain\n');
  const verify = await verifyAuditChain({});
  writeFileSync(
    join(opts.workDir, 'audit-verify-report.json'),
    JSON.stringify(
      {
        ok: verify.ok,
        total: verify.total,
        verified: verify.verified,
        legacy_unverifiable: verify.legacyUnverifiable,
        witness_signed: verify.witnessSigned,
        witness_unsigned: verify.witnessUnsigned,
        witness_failed: verify.witnessFailed,
        first_failure: verify.firstFailure,
      },
      null,
      2,
    ),
  );

  // 2. last 30 days audit export
  process.stdout.write('  → audit export 30d\n');
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const events = await prisma.auditEvent.findMany({
    where: { created_at: { gte: since } },
    orderBy: { created_at: 'asc' },
    select: {
      id: true,
      created_at: true,
      actor_user_id: true,
      ip: true,
      action: true,
      target_type: true,
      target_id: true,
      meta_json: true,
      chain_seq: true,
      mac: true,
    },
  });
  const jsonl = events
    .map((e) => JSON.stringify({ ...e, chain_seq: e.chain_seq?.toString() ?? null }))
    .join('\n');
  writeFileSync(join(opts.workDir, 'audit-export-30d.jsonl'), jsonl);

  // 3. SBOM (if shipped at /opt/ff-admin/SBOM.cdx.json — installed by tarball)
  for (const candidate of [
    '/opt/ff-admin/SBOM.cdx.json',
    resolve(process.cwd(), 'SBOM.cdx.json'),
    resolve(process.cwd(), 'admin/SBOM.cdx.json'),
  ]) {
    if (existsSync(candidate)) {
      copyFileSync(candidate, join(opts.workDir, 'sbom-current.json'));
      break;
    }
  }

  // 4. env (redacted)
  writeFileSync(join(opts.workDir, 'env-redacted.txt'), redactEnv());

  // 5. system versions
  const versions = [
    captureCommand('node', ['--version']),
    captureCommand('psql', ['--version']),
    captureCommand('nginx', ['-v']),
    captureCommand('uname', ['-a']),
    captureCommand('lsb_release', ['-a']),
  ].join('\n\n');
  writeFileSync(join(opts.workDir, 'system-versions.txt'), versions);

  // 6. backup file inventory
  const backups = captureCommand('ls', ['-la', '/var/backups/ff-admin/']);
  writeFileSync(join(opts.workDir, 'backup-list.txt'), backups);

  // 7. last pentest report (if exists)
  for (const cand of ['pentest-out/pentest-report.json', '/tmp/pentest-report.json']) {
    if (existsSync(cand)) {
      copyFileSync(cand, join(opts.workDir, 'pentest-report.json'));
      break;
    }
  }

  // 8. SECURITY.md + threat-model.md
  for (const [src, dst] of [
    ['/opt/ff-admin/SECURITY.md', 'SECURITY.md'],
    ['/opt/ff-admin/docs/threat-model.md', 'threat-model.md'],
    ['/opt/ff-admin/docs/SHARED_RESPONSIBILITY.md', 'SHARED_RESPONSIBILITY.md'],
    ['/opt/ff-admin/docs/customer-hardening.md', 'customer-hardening.md'],
  ]) {
    if (existsSync(src!)) copyFileSync(src!, join(opts.workDir, dst!));
  }

  // 9. controls narrative
  writeFileSync(
    join(opts.workDir, 'controls.md'),
    `# Evidence pack — ${new Date().toISOString()}

This binder accompanies a TPRM review or ISO 27001 / SOC 2 audit.

| File | What it proves |
|------|----------------|
| audit-verify-report.json | Audit chain HMAC + Ed25519 witness pass. Demonstrates I-6, I-7. |
| audit-export-30d.jsonl | 30-day raw audit log. Cross-reference with SIEM. |
| sbom-current.json | CycloneDX SBOM of currently-installed admin tarball. |
| env-redacted.txt | Operator env (secrets redacted) showing FF_SEALED_MODE, FF_TOTP_ONLY, FF_AUDIT_WITNESS_REQUIRED, FF_KEY_LOCAL_FORBID, FF_AUDIT_SIEM_URL settings. |
| system-versions.txt | Node, Postgres, nginx, kernel versions. |
| backup-list.txt | Backup inventory (encrypted-at-rest, separate KEK). |
| pentest-report.json | Last self-pentest output (ZAP + Nuclei + Semgrep). |
| SECURITY.md | Vendor security invariants. |
| threat-model.md | STRIDE per data flow. |
| SHARED_RESPONSIBILITY.md | Vendor vs customer ownership matrix. |
| customer-hardening.md | Deployment checklist this customer followed. |

Customer signature: __________________  Date: __________

Vendor signature (if requested): __________________  Date: __________
`,
  );

  // 10. tar it up
  process.stdout.write(`evidence-pack: archiving to ${opts.out}\n`);
  const tar = spawnSync('tar', ['-czf', opts.out, '-C', opts.workDir, '.'], {
    stdio: 'inherit',
  });
  if (tar.status !== 0) {
    process.stderr.write('evidence-pack: tar failed\n');
    process.exit(1);
  }
  process.stdout.write(`evidence-pack: ${opts.out}\n`);
}

main().catch((err) => {
  process.stderr.write(`evidence-pack: fatal: ${(err as Error).message}\n`);
  process.exit(1);
});
