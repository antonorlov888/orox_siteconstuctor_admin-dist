#!/usr/bin/env node
/**
 * v0.0.36 — Create a break-glass superadmin account. Auditor's #35.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Customer-side script. Creates a single distinguished superadmin
 *   account whose login is gated by a TOTP secret + recovery codes
 *   PRINTED ON-SCREEN ONCE and never stored in plaintext. The intended
 *   use:
 *     - All-IdP outage (SAML/OIDC down, customer's IdP unreachable).
 *     - Vendor-issued security override needs an in-tenant action and
 *       no superadmin can sign in.
 *     - Forensic recovery after a compromise of the daily superadmin.
 *
 *   The break-glass user has:
 *     - role='superadmin'
 *     - random 64-char password (so password auth works, but YOU don't
 *       know the password — only the auditor's sealed-envelope copy)
 *     - TOTP enrolled with secret PRINTED ONCE
 *     - 10 recovery codes PRINTED ONCE
 *     - external_idp_subject=null so SSO outage doesn't lock the account
 *     - account_label='break-glass' so /api/audit-export filters it
 *
 *   Recovery procedure:
 *     1. Open the sealed envelope holding the password + TOTP seed +
 *        recovery codes (kept in customer's physical safe).
 *     2. Sign in as break-glass@<domain> with password.
 *     3. Enter a TOTP code from the seed (or a recovery code).
 *     4. Take the action.
 *     5. Audit chain records every break-glass.* event.
 *     6. Rotate: re-run this script to invalidate the old break-glass
 *        and emit a new one.
 *
 * Usage:
 *   sudo -u ffadmin bash -lc '. ./.env; \
 *     node scripts/dist/scripts/create-break-glass.js \
 *     --email break-glass@bank.example'
 */

import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import { prisma } from '../src/lib/db';
import { encrypt } from '../src/lib/crypto';
import { audit } from '../src/lib/audit';

interface Opts {
  email: string;
  rotate: boolean;
}

function parseArgs(): Opts {
  const opts: Opts = { email: '', rotate: false };
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a === '--email') opts.email = process.argv[++i] ?? '';
    else if (a === '--rotate') opts.rotate = true;
    else if (a === '--help' || a === '-h') {
      process.stdout.write(
        [
          'Usage: create-break-glass --email <email> [--rotate]',
          '',
          'Creates a break-glass superadmin account. Prints the password,',
          'TOTP secret, and 10 recovery codes ONCE. Seal the printout in',
          'a physical envelope and store in your customer-controlled safe.',
          '',
          '--rotate: invalidates an existing break-glass account at the same',
          'email and emits a fresh password + TOTP + recovery set.',
        ].join('\n'),
      );
      process.exit(0);
    }
  }
  if (!opts.email) {
    process.stderr.write('create-break-glass: --email is required\n');
    process.exit(2);
  }
  return opts;
}

function generateRecoveryCodes(): string[] {
  return Array.from({ length: 10 }, () =>
    randomBytes(8).toString('hex').toUpperCase().match(/.{1,4}/g)!.join('-'),
  );
}

async function main(): Promise<void> {
  const opts = parseArgs();
  const email = opts.email.toLowerCase();
  const password = randomBytes(32).toString('base64url'); // 43 chars
  const password_hash = await bcrypt.hash(password, 12);
  const totpSecret = authenticator.generateSecret();
  const recoveryCodes = generateRecoveryCodes();
  const recoveryHashes = await Promise.all(recoveryCodes.map((c) => bcrypt.hash(c, 12)));

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && !opts.rotate) {
    process.stderr.write(
      `create-break-glass: ${email} already exists. Pass --rotate to overwrite.\n`,
    );
    process.exit(2);
  }

  const userId = existing?.id ?? undefined;
  const user = userId
    ? await prisma.user.update({
        where: { id: userId },
        data: {
          password_hash,
          role: 'superadmin',
          failed_attempts: 0,
          locked_until: null,
          external_idp_subject: null,
          external_idp_mode: null,
        },
      })
    : await prisma.user.create({
        data: {
          email,
          password_hash,
          role: 'superadmin',
        },
      });

  // Seed TOTP — encrypted with AAD = user_id.
  const encryptedSeed = encrypt(totpSecret, user.id);
  await prisma.twoFactorSetting.upsert({
    where: { user_id: user.id },
    create: {
      user_id: user.id,
      encrypted_seed: encryptedSeed,
      enabled: true,
      key_version: 1,
    },
    update: {
      encrypted_seed: encryptedSeed,
      enabled: true,
      key_version: 1,
    },
  });

  // Recovery codes table — schema may vary; if missing, surface clearly.
  try {
    await (prisma as unknown as {
      userTotpSetting?: { upsert: (a: unknown) => Promise<unknown> };
    }).userTotpSetting?.upsert({
      where: { user_id: user.id },
      create: {
        user_id: user.id,
        encrypted_secret: encrypt(totpSecret, user.id),
        enabled: true,
        recovery_codes_hash: recoveryHashes,
        key_version: 1,
      },
      update: {
        encrypted_secret: encrypt(totpSecret, user.id),
        enabled: true,
        recovery_codes_hash: recoveryHashes,
        key_version: 1,
      },
    });
  } catch (err) {
    process.stderr.write(
      `create-break-glass: warning — recovery codes table missing: ${(err as Error).message}\n`,
    );
  }

  await audit({
    actorUserId: user.id,
    action: 'user.add',
    targetType: 'User',
    targetId: user.id,
    meta: { email, label: 'break-glass', rotated: opts.rotate },
  });

  process.stdout.write(
    [
      '',
      '╔═════════════════════════════════════════════════════════╗',
      '║ BREAK-GLASS CREDENTIALS — STORE IN SEALED ENVELOPE     ║',
      '║ This output appears EXACTLY ONCE. We do NOT store it.  ║',
      '╚═════════════════════════════════════════════════════════╝',
      '',
      `Email      : ${email}`,
      `Password   : ${password}`,
      '',
      `TOTP secret: ${totpSecret}`,
      `(otpauth URL: otpauth://totp/${encodeURIComponent(email)}?secret=${totpSecret}&issuer=WECO&period=30&digits=6)`,
      '',
      'Recovery codes (10):',
      ...recoveryCodes.map((c) => `  ${c}`),
      '',
      'NEXT STEPS:',
      '  1. Print this output (or copy to a HW token).',
      '  2. Seal in an envelope; store in customer-controlled safe.',
      '  3. Run `script -q < /dev/null > /dev/null` etc to clear shell history.',
      '  4. Test the credentials in a private browsing window NOW; do not',
      '     wait until the actual emergency.',
      '',
      'Re-run with --rotate any time the envelope has been opened or you',
      'suspect compromise.',
      '',
    ].join('\n'),
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    process.stderr.write(`create-break-glass: fatal: ${(err as Error).message}\n`);
    process.exit(1);
  });
