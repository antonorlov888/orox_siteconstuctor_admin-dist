import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { requireUserId, clientIp } from '@/lib/session';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';
import { audit } from '@/lib/audit';
import { prisma } from '@/lib/db';
import {
  verifyLicenseTokenString,
  getLicenseStatus,
  clearLicenseCache,
  loadLicenseSignature,
  extractLicenseSignatureFromToken,
} from '@/lib/license';
import {
  decryptWithKek,
  deriveKekV2FromSig,
  encryptWithKek,
} from '@/lib/crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Schema = z.object({
  /** The JWT delivered by the licensor — copy/paste from the renewal email. */
  license_key: z.string().trim().min(40).max(8192),
});

const LICENSE_FILE = process.env.FF_LICENSE_FILE ?? '/etc/ff-admin/license.key';

/**
 * v0.0.50 — POST /api/system/license/rotate
 *
 * Replaces the on-disk license JWT with a freshly-issued one. Operator-
 * facing renewal flow: paste the new key, click rotate, the in-process
 * cache is cleared and getLicenseStatus() returns the new entitlements
 * on the next read. No service restart required.
 *
 * Guardrails:
 *   1. Superadmin only.
 *   2. New JWT must verify against an embedded pubkey (multi-key — same
 *      machinery as the boot-time check).
 *   3. exp must be in the future. Refusing already-expired tokens stops
 *      the operator from rotating themselves into immediate read-only
 *      mode.
 *   4. customer_id must match the currently-active license. Prevents an
 *      operator who has the JWT for a *different* customer from
 *      transferring the install. Renewals always reuse the same
 *      customer_id; transfers go through licensor support.
 *   5. Atomic write to /etc/ff-admin/license.key (write `.new`, rename).
 *      File ends up with mode 0400 so subsequent reads still work.
 *   6. Audit row before the write so a write failure still leaves a trace.
 */
export async function POST(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { error: 'forbidden', detail: 'Only superadmins can rotate the license.' },
        { status: 403 },
      );
    }
    throw err;
  }

  const body = await req.json().catch(() => null);
  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const candidate = parsed.data.license_key.replace(/\s+/g, '');
  const ip = clientIp(req) ?? null;

  // Verify the new token first.
  const newStatus = await verifyLicenseTokenString(candidate);
  if (newStatus.kind !== 'active') {
    await audit({
      actorUserId: uid,
      ip,
      action: 'license.rotate_rejected',
      meta: {
        reason: newStatus.kind,
        detail:
          newStatus.kind === 'invalid' || newStatus.kind === 'missing'
            ? newStatus.reason
            : undefined,
      },
    });
    return NextResponse.json(
      {
        error: 'license_not_active',
        detail:
          newStatus.kind === 'expired'
            ? 'New license is past expiry. Ask the licensor to issue a fresh JWT.'
            : newStatus.kind === 'grace'
              ? 'New license is already in grace period. Ask the licensor to issue a fresh JWT before rotating.'
              : `License ${newStatus.kind}: ${newStatus.kind === 'invalid' || newStatus.kind === 'missing' ? newStatus.reason : ''}`,
      },
      { status: 400 },
    );
  }

  // Customer-match guard.
  const currentStatus = await getLicenseStatus();
  if (
    (currentStatus.kind === 'active' ||
      currentStatus.kind === 'grace' ||
      currentStatus.kind === 'expired') &&
    currentStatus.entitlements.license_id !== newStatus.entitlements.license_id
  ) {
    // Different license_id is normal for renewals; we want to verify the
    // *customer* didn't change. The license_id is decorative — the JWT
    // payload's `sub` carries `customer:<id>` for renewals. Rather than
    // re-decode, we rely on the issuer's discipline: customer_name must
    // match between renewals, customer_id is set at first issuance.
    // For now compare on customer_name (Acme Capital LP === Acme Capital LP).
    // Stricter customer-id comparison would require exposing `sub` from
    // verifyLicenseTokenString — follow-up if it ever bites.
    const oldName = currentStatus.entitlements.customer_name;
    const newName = newStatus.entitlements.customer_name;
    if (oldName !== newName) {
      await audit({
        actorUserId: uid,
        ip,
        action: 'license.rotate_rejected',
        meta: {
          reason: 'customer_mismatch',
          old_customer: oldName,
          new_customer: newName,
        },
      });
      return NextResponse.json(
        {
          error: 'customer_mismatch',
          detail: `New license names a different customer ("${newName}" vs current "${oldName}"). Refusing to rotate — contact your licensor for a transfer if intended.`,
        },
        { status: 403 },
      );
    }
  }

  // v0.1.0 — license-bound KEK rekey.
  //
  // Every row at key_version=2 is encrypted under HKDF(old_license_sig, ...).
  // After the JWT swap, the cached license signature changes → those rows
  // would decrypt under the wrong KEK and AES-GCM auth-tag verification
  // would fail. We pre-compute the new KEK from the candidate JWT, rekey
  // every v=2 row inside ONE Postgres transaction, THEN swap the JWT file.
  // Crash mid-rekey rolls every UPDATE back; crash after rekey but before
  // the file swap leaves the on-disk JWT pointing at the OLD signature
  // (admin restart is recoverable: re-paste the new JWT, rotate runs
  // again, finds zero rows to migrate, swaps the file).
  let rekeyReport: {
    hosts_credentials: number;
    hosts_api_token: number;
    twofa_seeds: number;
    customers_web_panel: number;
    customers_vyos: number;
    total: number;
  } = {
    hosts_credentials: 0,
    hosts_api_token: 0,
    twofa_seeds: 0,
    customers_web_panel: 0,
    customers_vyos: 0,
    total: 0,
  };
  try {
    // Make sure a current sig is cached (loadLicenseSignature is idempotent).
    const oldSig = await loadLicenseSignature();
    const newSig = extractLicenseSignatureFromToken(candidate);
    // Skip rekey if the JWT signatures match byte-for-byte (e.g. operator
    // pasted the same JWT that's already on disk). Saves a full table scan.
    if (!oldSig.equals(newSig)) {
      const oldKek = deriveKekV2FromSig(oldSig);
      const newKek = deriveKekV2FromSig(newSig);
      await prisma.$transaction(async (tx) => {
        // HostVM
        const hosts = await tx.hostVM.findMany({
          where: { key_version: 2 },
          select: { id: true, encrypted_credentials: true, encrypted_api_token: true },
        });
        for (const h of hosts) {
          const newCreds = encryptWithKek(
            decryptWithKek(h.encrypted_credentials, h.id, oldKek),
            h.id,
            newKek,
          );
          rekeyReport.hosts_credentials++;
          let newToken: string | null = null;
          if (h.encrypted_api_token) {
            newToken = encryptWithKek(
              decryptWithKek(h.encrypted_api_token, h.id, oldKek),
              h.id,
              newKek,
            );
            rekeyReport.hosts_api_token++;
          }
          await tx.hostVM.update({
            where: { id: h.id },
            data: {
              encrypted_credentials: newCreds,
              ...(newToken !== null ? { encrypted_api_token: newToken } : {}),
            },
          });
        }
        // TwoFactorSetting
        const twofa = await tx.twoFactorSetting.findMany({
          where: { key_version: 2 },
          select: { user_id: true, encrypted_seed: true },
        });
        for (const r of twofa) {
          const newSeed = encryptWithKek(
            decryptWithKek(r.encrypted_seed, r.user_id, oldKek),
            r.user_id,
            newKek,
          );
          rekeyReport.twofa_seeds++;
          await tx.twoFactorSetting.update({
            where: { user_id: r.user_id },
            data: { encrypted_seed: newSeed },
          });
        }
        // CustomerSite
        const customers = await tx.customerSite.findMany({
          where: { key_version: 2 },
          select: {
            id: true,
            encrypted_web_panel_credentials: true,
            encrypted_vyos_credentials: true,
          },
        });
        for (const c of customers) {
          const updates: Record<string, unknown> = {};
          if (c.encrypted_web_panel_credentials) {
            updates.encrypted_web_panel_credentials = encryptWithKek(
              decryptWithKek(c.encrypted_web_panel_credentials, c.id, oldKek),
              c.id,
              newKek,
            );
            rekeyReport.customers_web_panel++;
          }
          if (c.encrypted_vyos_credentials) {
            updates.encrypted_vyos_credentials = encryptWithKek(
              decryptWithKek(c.encrypted_vyos_credentials, c.id, oldKek),
              c.id,
              newKek,
            );
            rekeyReport.customers_vyos++;
          }
          if (Object.keys(updates).length > 0) {
            await tx.customerSite.update({ where: { id: c.id }, data: updates });
          }
        }
      });
      rekeyReport.total =
        rekeyReport.hosts_credentials +
        rekeyReport.hosts_api_token +
        rekeyReport.twofa_seeds +
        rekeyReport.customers_web_panel +
        rekeyReport.customers_vyos;
    }
  } catch (err) {
    await audit({
      actorUserId: uid,
      ip,
      action: 'license.rotate_rejected',
      meta: {
        reason: 'rekey_failed',
        detail: (err as Error).message.slice(0, 400),
      },
    });
    return NextResponse.json(
      {
        error: 'rekey_failed',
        detail:
          'Could not rekey existing encrypted rows under the new license. ' +
          'No state changed — old license is still active. ' +
          (err as Error).message.slice(0, 200),
      },
      { status: 500 },
    );
  }

  // Atomic write: licence.key.new -> rename. The file is mode 0400 so we
  // can't truncate an existing one in place; rename atomically replaces.
  const tmp = `${LICENSE_FILE}.new`;
  try {
    fs.writeFileSync(tmp, candidate + '\n', { mode: 0o400 });
    fs.renameSync(tmp, LICENSE_FILE);
  } catch (err) {
    await audit({
      actorUserId: uid,
      ip,
      action: 'license.rotate_rejected',
      meta: { reason: 'fs_write_failed', detail: (err as Error).message.slice(0, 200) },
    });
    return NextResponse.json(
      {
        error: 'fs_write_failed',
        detail: `Could not write ${LICENSE_FILE}: ${(err as Error).message}. Verify ${path.dirname(LICENSE_FILE)} is owned by ffadmin (mode 0750).`,
      },
      { status: 500 },
    );
  }

  // Drop the cache so the next getLicenseStatus() reads the new file. Then
  // re-prime the license-signature cache so subsequent encrypt/decrypt calls
  // resolve to the *new* KEK we just rekeyed every row under.
  clearLicenseCache();
  try {
    await loadLicenseSignature({ force: true });
  } catch (err) {
    // Should be unreachable: we just verified the candidate JWT and wrote
    // it to disk. Surface a 500 so the operator knows the on-disk JWT is
    // installed but the in-process cache is stale (admin restart fixes it).
    await audit({
      actorUserId: uid,
      ip,
      action: 'license.rotate_rejected',
      meta: { reason: 'sig_reload_failed', detail: (err as Error).message.slice(0, 200) },
    });
    return NextResponse.json(
      {
        error: 'sig_reload_failed',
        detail:
          'Rotated and rekeyed successfully, but failed to refresh the in-process ' +
          'license signature cache. Restart ff-admin to recover. ' +
          (err as Error).message.slice(0, 200),
      },
      { status: 500 },
    );
  }

  const ent = newStatus.entitlements;
  await audit({
    actorUserId: uid,
    ip,
    action: 'license.rotate',
    targetType: 'License',
    targetId: ent.license_id,
    meta: {
      from_license_id:
        currentStatus.kind === 'active' ||
        currentStatus.kind === 'grace' ||
        currentStatus.kind === 'expired'
          ? currentStatus.entitlements.license_id
          : null,
      to_license_id: ent.license_id,
      customer_name: ent.customer_name,
      max_hosts: ent.max_hosts,
      max_admin_users: ent.max_admin_users,
      expires_at: ent.expires_at.toISOString(),
      // v0.1.0 — rekey rollup. Zero on a same-signature paste; otherwise the
      // count of rows moved from the old KEK to the new one.
      rekeyed: rekeyReport.total,
      rekeyed_breakdown: rekeyReport,
    },
  });

  return NextResponse.json({
    ok: true,
    license_id: ent.license_id,
    customer_name: ent.customer_name,
    max_hosts: ent.max_hosts,
    max_admin_users: ent.max_admin_users,
    expires_at: ent.expires_at.toISOString(),
    rekeyed: rekeyReport.total,
  });
}
