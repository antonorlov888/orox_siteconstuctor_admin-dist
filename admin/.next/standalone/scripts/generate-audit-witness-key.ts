#!/usr/bin/env node
/**
 * v0.0.32 — generate an Ed25519 keypair for the audit-witness.
 *
 * Usage:
 *   node scripts/dist/scripts/generate-audit-witness-key.js [outdir]
 *
 *   outdir defaults to /etc/ff-admin/. Writes:
 *     audit-witness.key       (private, 0400, ffadmin:ffadmin)
 *     audit-witness.pub.ed25519 (public, 0644)
 *
 * After generation, set in admin/.env:
 *   FF_AUDIT_WITNESS_KEY=file:/etc/ff-admin/audit-witness.key
 *
 * For sealed-mode (FF_AUDIT_WITNESS_REQUIRED=1) ALSO move the private key
 * to a YubiHSM / KMS / offline USB and replace the file: prefix with the
 * appropriate provider URI when v0.0.33 ships KMS providers.
 */

import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync, chmodSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';

function main(): void {
  const outdir = process.argv[2] ?? '/etc/ff-admin';
  if (!existsSync(outdir)) {
    mkdirSync(outdir, { recursive: true });
  }
  const privPath = join(outdir, 'audit-witness.key');
  const pubPath = join(outdir, 'audit-witness.pub.ed25519');

  if (existsSync(privPath)) {
    process.stderr.write(
      `generate-audit-witness-key: ${privPath} already exists. Refusing to overwrite.\n` +
        `If you really want to rotate, move the old key aside first:\n` +
        `  sudo mv ${privPath} ${privPath}.$(date +%Y%m%d).bak\n`,
    );
    process.exit(2);
  }

  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }) as string;

  writeFileSync(privPath, privPem, { flag: 'wx' });
  chmodSync(privPath, 0o400);
  writeFileSync(pubPath, pubPem, { flag: 'wx' });
  chmodSync(pubPath, 0o644);

  // Print a fingerprint so the operator can verify the keypair was written.
  // (SHA-256 of the public key DER, hex-truncated to 16 chars.)
  const pubDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const fp = require('node:crypto')
    .createHash('sha256')
    .update(pubDer)
    .digest('hex')
    .slice(0, 16);

  process.stdout.write(
    [
      `Wrote ${privPath} (0400)`,
      `Wrote ${pubPath} (0644)`,
      `Fingerprint: ${fp}`,
      '',
      'Next steps:',
      `  1. Verify ownership:  sudo chown ffadmin:ffadmin ${privPath}`,
      `  2. Add to admin/.env: FF_AUDIT_WITNESS_KEY=file:${privPath}`,
      `  3. Restart admin:     sudo systemctl restart ff-admin`,
      `  4. Verify integration: sudo -u ffadmin bash -lc '. ./.env; node scripts/dist/scripts/audit-verify.js --witness-pub ${pubPath}'`,
      '',
      'For bank-acceptable sealed-mode, ALSO:',
      '  - Move the private key to a YubiHSM / KMS / offline USB',
      '  - Set FF_AUDIT_WITNESS_REQUIRED=1 (refuses to write unsigned rows)',
      '',
    ].join('\n'),
  );
}

main();
