#!/usr/bin/env node
/**
 * Creates (or updates) the initial admin user.
 *
 * Usage (invoked by install.sh):
 *   SEED_ADMIN_EMAIL=admin@local SEED_ADMIN_PASSWORD=... node scripts/seed-admin.js
 *
 * Idempotent: if the email already exists with the same password we no-op.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// M-4: bcrypt cost bumped 10 -> 12.
// M-5: minimum password length 12. Short passwords are the single biggest
// realistic risk factor — operators drop `SEED_ADMIN_PASSWORD=x` into the
// installer more often than anyone wants to admit.
const BCRYPT_COST = 12;
const MIN_PASSWORD_LEN = 12;

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@local').toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) {
    console.error('SEED_ADMIN_PASSWORD env var is required');
    process.exit(2);
  }
  if (password.length < MIN_PASSWORD_LEN) {
    console.error(
      `SEED_ADMIN_PASSWORD too short: need at least ${MIN_PASSWORD_LEN} characters`,
    );
    process.exit(2);
  }
  const hash = await bcrypt.hash(password, BCRYPT_COST);
  // v0.0.14 — the seeded user is ALWAYS a superadmin. seed-admin only runs
  // on a fresh install (install.sh does not re-seed), so this is the
  // first user on the box and owns the right to create other admins +
  // edit branding. The migration 20260425_v0_0_14_branding_role handles
  // the promotion for pre-v0.0.14 installs that upgraded into this version.
  //
  // If the user already exists (re-run of seed-admin, which install.sh
  // doesn't do but is possible in dev), the `update` path preserves the
  // existing role rather than flipping it, so a deliberate demotion
  // stays stable across script runs.
  const existing = await prisma.user.findUnique({ where: { email }, select: { role: true } });
  await prisma.user.upsert({
    where: { email },
    create: { email, password_hash: hash, role: 'superadmin' },
    update: { password_hash: hash, role: existing?.role ?? 'admin' },
  });
  console.log(`Seeded admin user: ${email} (role=${existing?.role ?? 'superadmin'})`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
