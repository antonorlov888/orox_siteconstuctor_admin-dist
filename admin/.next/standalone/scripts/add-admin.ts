#!/usr/bin/env node
/**
 * Add or update an admin user.
 *
 * Usage:
 *   node scripts/dist/add-admin.js <email> [password]
 *
 * If password is omitted a random one is generated and printed to stdout.
 * If the user already exists, its password is updated (no duplicate row).
 */
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { requireCapacity, LicenseRequiredError } from '../src/lib/license';

const prisma = new PrismaClient();

// M-4: bcrypt cost bumped 10 -> 12.
// M-5: operator-supplied passwords must be >= 12 chars. Generated passwords
// are already 20 chars, so the check only fires when an operator passes one
// explicitly.
const BCRYPT_COST = 12;
const MIN_PASSWORD_LEN = 12;

function generatePassword(): string {
  // 18 bytes → 24 chars base64 → strip / + =, take first 20.
  return randomBytes(18).toString('base64').replace(/[/+=]/g, '').slice(0, 20);
}

async function main() {
  const emailArg = process.argv[2]?.toLowerCase();
  const passwordArg = process.argv[3];
  if (!emailArg) {
    console.error('Usage: node add-admin.js <email> [password]');
    process.exit(2);
  }
  if (passwordArg !== undefined && passwordArg.length < MIN_PASSWORD_LEN) {
    console.error(
      `password too short: need at least ${MIN_PASSWORD_LEN} characters`,
    );
    process.exit(2);
  }
  const password = passwordArg || generatePassword();
  const hash = await bcrypt.hash(password, BCRYPT_COST);

  const existing = await prisma.user.findUnique({ where: { email: emailArg } });
  if (existing) {
    await prisma.user.update({
      where: { email: emailArg },
      data: { password_hash: hash, failed_attempts: 0, locked_until: null },
    });
    console.log(JSON.stringify({ email: emailArg, password_updated: true }));
  } else {
    // License gate: refuse to add a new admin user if we are at the seat cap.
    // Updating an existing user's password is NOT gated — that's a safety
    // affordance so a locked-out customer with an expired license can still
    // rotate credentials.
    const existingUserCount = await prisma.user.count();
    try {
      await requireCapacity('max_admin_users', existingUserCount);
    } catch (err) {
      if (err instanceof LicenseRequiredError) {
        console.error(`license: ${err.message}`);
        process.exit(3);
      }
      throw err;
    }
    await prisma.user.create({
      data: { email: emailArg, password_hash: hash, role: 'admin' },
    });
    console.log(JSON.stringify({ email: emailArg, password, created: true }));
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
