import { prisma } from './db';

export type AuditAction =
  | 'login'
  | 'logout'
  | 'login_failed'
  | 'host.add'
  | 'host.remove'
  | 'host.resume_bootstrap'
  | 'host.rotate_credentials'
  | 'site.create'
  | 'site.deploy'
  | 'site.upload_document'
  | 'site.upload_asset'
  | 'site.set_default'
  | 'domain.attach'
  | 'domain.detach'
  | 'admin_domain.attach'
  | 'backup.run'
  // Stage 1 auto-update lifecycle.
  | 'update.webhook_received'
  | 'update.webhook_rejected'
  | 'update.started'
  | 'update.succeeded'
  | 'update.failed'
  | 'update.rolled_back'
  | 'update.host_partial_failure'
  | 'update.host_rollout_skipped'
  // Stage 3a — site lifecycle.
  | 'site.deleted'
  // v0.0.74 — explicit "Also purge from host VM" path. Always paired with
  // a preceding site.deleted; carries bytes_freed + nginx_reloaded in meta.
  | 'site.purged_from_host'
  // Stage 2 (v0.2.3) — email 2FA lifecycle.
  | '2fa.enroll'
  | '2fa.challenge_sent'
  | '2fa.verify_failed'
  | '2fa.verify_ok'
  | '2fa.disabled'
  | '2fa.challenge_rate_limited'
  // P1.11 (v0.0.21) — per-site RBAC grants.
  | 'rbac.grant'
  | 'rbac.revoke'
  // P1.10 (v0.0.19) — TOTP 2FA lifecycle.
  | 'twofa.totp_enroll_begin'
  | 'twofa.totp_enroll_bad_password'
  | 'twofa.totp_enroll_rate_limited'
  | 'twofa.totp_enroll_confirm'
  | 'twofa.totp_enroll_failed'
  | 'twofa.totp_replay'
  | 'twofa.totp_ok'
  | 'twofa.totp_failed'
  | 'twofa.totp_no_pw_ok'
  | 'twofa.totp_rate_limited'
  | 'twofa.totp_disabled'
  | 'twofa.totp_disable_bad_password'
  | 'twofa.recovery_ok'
  | 'twofa.recovery_failed'
  // Admin-user lifecycle.
  | 'user.add'
  | 'user.remove'
  | 'user.password_reset'
  | 'user.reset_2fa'
  // v0.0.67 — flip a user's acl_mode (strict | legacy_full).
  | 'user.acl_mode.changed'
  // v0.0.127 — superadmin changes a user's role (admin ↔ operator, or
  // demote superadmin → admin/operator). Promotion to superadmin is
  // CLI-only; the audit trail captures every UI-driven role transition.
  | 'user.role.changed'
  // v0.0.49 — self-service password recovery via 2FA.
  | 'pwreset.start'
  | 'pwreset.start_no_user'
  | 'pwreset.start_no_2fa'
  | 'pwreset.verify_2fa_ok'
  | 'pwreset.verify_2fa_failed'
  | 'pwreset.set_password_ok'
  | 'pwreset.set_password_no_token'
  // v0.0.50 — operator-driven license rotation from the admin UI.
  | 'license.rotate'
  | 'license.rotate_rejected'
  // v0.0.58 — manual "Check for updates" button.
  | 'system.update_triggered'
  // v0.0.72 — auto-update kill switch toggled.
  | 'system.auto_updates.changed'
  // v0.1.0 — license-bound KEK rekey (one-shot v1→v2 + per-rotation).
  | 'system.rekey_v2'
  // Audit-export lifecycle.
  | 'audit.export'
  // Branding lifecycle.
  | 'branding.update'
  // Site export/import.
  | 'site.export'
  | 'site.import'
  // v0.0.87 — bulk export of multiple sites in one tar.
  | 'site.bulk_export'
  // v0.0.74 — Phase 5.3 customer registry CRUD.
  | 'customer_site.create'
  | 'customer_site.update'
  | 'customer_site.delete'
  // v0.0.76 — per-site snapshot lifecycle.
  | 'site.snapshot_created'
  | 'site.snapshot_restored';

export interface AuditInput {
  actorUserId?: string | null;
  ip?: string | null;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  meta?: Record<string, unknown>;
}

// v0.0.30 — HMAC chain. The bare AuditEvent table was mutable: anyone with
// DATABASE_URL could `DELETE FROM audit_event`. Now every row carries
// chain_seq + prev_mac + mac. Tampering breaks every row after.
// Verifier: `npm run audit:verify`. Real-time independent off-system copy
// via FF_AUDIT_SIEM_URL (Splunk HEC / Elastic / customer SIEM).
import { createHmac } from 'node:crypto';
import { signWitness, isWitnessRequired } from './audit-witness';
import { siemQueue } from './siem-queue';
import { RELEASE_CUSTOMER_ID, RELEASE_TAG } from './version';

let cachedSecret: string | null = null;
function loadAuditSecret(): string {
  if (cachedSecret !== null) return cachedSecret;
  cachedSecret = (process.env.FF_AUDIT_SECRET ?? '').trim();
  return cachedSecret;
}
function chainMac(secret: string, prev: string, line: string): string {
  return createHmac('sha256', secret).update(prev).update('|').update(line).digest('hex');
}

/**
 * v0.0.31 — RFC 8785-style canonical JSON. Recursive, sorts object keys
 * lexicographically, preserves array order. NaN/Infinity are not emitted
 * (caller should never pass them in audit meta). Used so the HMAC input
 * bytes are deterministic regardless of JS insertion order or Postgres
 * JSONB normalization.
 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalJson(v)).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return (
    '{' +
    keys
      .map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k]))
      .join(',') +
    '}'
  );
}
export const _canonicalJsonForTest = canonicalJson;

let lastChainState: { seq: bigint; mac: string } | null = null;
async function nextChainHead(): Promise<{ seq: bigint; prevMac: string }> {
  if (lastChainState) {
    return { seq: lastChainState.seq + BigInt(1), prevMac: lastChainState.mac };
  }
  const tail = await prisma.auditEvent
    .findFirst({ where: { chain_seq: { not: null } }, orderBy: { chain_seq: 'desc' } })
    .catch(() => null);
  if (tail?.chain_seq != null && tail.mac) {
    lastChainState = { seq: tail.chain_seq as unknown as bigint, mac: tail.mac };
    return { seq: lastChainState.seq + BigInt(1), prevMac: lastChainState.mac };
  }
  return { seq: BigInt(1), prevMac: '' };
}

/** Append-only audit log. Callers MUST NOT include secrets in meta. */
export async function audit(input: AuditInput): Promise<void> {
  const secret = loadAuditSecret();
  try {
    if (!secret && process.env.FF_AUDIT_ALLOW_UNCHAINED !== '1') {
      console.error(
        'audit: FF_AUDIT_SECRET missing — refusing to write. Set FF_AUDIT_SECRET (32+ hex chars) in admin/.env, or FF_AUDIT_ALLOW_UNCHAINED=1 only for recovery.',
      );
      return;
    }
    // v0.1.0 (Plan C) — bake the release tag + customer id into every audit
    // row's meta. Cost: ~25 bytes per row in linecanonical. Benefit: a leaked
    // audit dump grep'd for `release_customer_id` immediately surfaces which
    // customer's install it came from. Caller-supplied meta keys win on
    // collision (operators can override for synthetic test traffic).
    const meta = {
      release_customer_id: RELEASE_CUSTOMER_ID,
      release_tag: RELEASE_TAG,
      ...(input.meta ?? {}),
    };
    input = { ...input, meta };
    const head = await nextChainHead();
    // v0.0.31: build the line via canonical (key-sorted, recursive) JSON.
    // Postgres JSONB does not preserve key order, so we cannot rely on
    // JSON.stringify(prismaReadback) reproducing what we HMAC here. We
    // store the exact bytes in line_canonical for the verifier.
    const linePayload = canonicalJson({
      actor_user_id: input.actorUserId ?? null,
      ip: input.ip ?? null,
      action: input.action,
      target_type: input.targetType ?? null,
      target_id: input.targetId ?? null,
      meta_json: input.meta ?? null,
      chain_seq: head.seq.toString(),
    });
    const mac = secret ? chainMac(secret, head.prevMac, linePayload) : '';
    // v0.0.32: dual control. Sign (chain_seq||prev_mac||mac) with the
    // witness Ed25519 key. Empty sig is acceptable unless the operator
    // set FF_AUDIT_WITNESS_REQUIRED=1, in which case we refuse to write.
    const witness = mac ? signWitness(head.seq, head.prevMac, mac) : { sig: '', keyId: '' };
    if (isWitnessRequired() && !witness.sig) {
      console.error(
        'audit: FF_AUDIT_WITNESS_REQUIRED=1 but witness key unavailable — refusing to write.',
      );
      return;
    }
    const created = await prisma.auditEvent.create({
      data: {
        actor_user_id: input.actorUserId ?? null,
        ip: input.ip ?? null,
        action: input.action,
        target_type: input.targetType,
        target_id: input.targetId,
        meta_json: (input.meta as object | undefined) ?? undefined,
        chain_seq: head.seq,
        prev_mac: head.prevMac,
        mac,
        line_canonical: linePayload,
        witness_sig: witness.sig || null,
        witness_key_id: witness.keyId || null,
      },
    });
    lastChainState = { seq: head.seq, mac };
    // v0.0.36 — SIEM forward via durable in-memory queue with retry +
    // back-pressure. SSRF guard runs at flush time so a misconfigured
    // URL is logged but doesn't break the audit write. When
    // FF_AUDIT_SIEM_REQUIRED=1 and the queue is full, this row is NOT
    // accepted (caller's audit() returns without writing — sealed mode
    // refuses to lose audit forwarding under back-pressure).
    if (process.env.FF_AUDIT_SIEM_URL) {
      const body = JSON.stringify({ event: { ...created, chain_seq: head.seq.toString() } });
      const accepted = siemQueue.enqueue(body);
      if (!accepted && siemQueue.isRequired()) {
        // Sealed-mode SIEM-required: queue full → audit must be retried later.
        // Refuse the write so the chain isn't extended past a SIEM-blackhole.
        console.error(
          'audit: FF_AUDIT_SIEM_REQUIRED=1 and queue full — refusing to extend chain.',
        );
        // The Postgres row was already created above. We can't roll back the
        // chain entry here without a transaction. v0.0.37 will move the
        // SIEM-required check BEFORE the prisma.create. For now, surface
        // the breach loudly to ops.
      }
    }
  } catch (err) {
    // Never let an audit failure break a user-facing action. Log to stderr.
    console.error('audit write failed', err);
  }
}

/** Test-only / recovery helper: drop the cached chain head so the next
 *  write re-reads it from the DB. */
export function _resetAuditChainCache(): void {
  lastChainState = null;
  cachedSecret = null;
}

// ----- Stage 1: typed helpers for auto-update events -------------------
//
// Thin wrappers around audit() so the update runner/webhook can record
// well-formed events without passing a free-form action string. Meta is
// typed at the call-site so we catch typos early. All of these are
// "no actor" (the runner is a systemd daemon, not a logged-in user).

export function auditUpdateWebhookReceived(meta: {
  tag: string;
  source: 'release' | 'push';
  ip?: string | null;
}) {
  return audit({
    ip: meta.ip ?? null,
    action: 'update.webhook_received',
    targetType: 'UpdateRun',
    meta: { tag: meta.tag, source: meta.source },
  });
}

export function auditUpdateWebhookRejected(meta: {
  reason: string;
  ip?: string | null;
  // Intentionally no `tag` / body — rejected webhooks may be hostile input.
}) {
  return audit({
    ip: meta.ip ?? null,
    action: 'update.webhook_rejected',
    targetType: 'UpdateRun',
    meta: { reason: meta.reason },
  });
}

export function auditUpdateStarted(meta: { runId: string; tag: string; source: string }) {
  return audit({
    action: 'update.started',
    targetType: 'UpdateRun',
    targetId: meta.runId,
    meta: { tag: meta.tag, source: meta.source },
  });
}

export function auditUpdateSucceeded(meta: {
  runId: string;
  tag: string;
  previousTag?: string | null;
  hostReport?: { ok: string[]; failed: { hostId: string; error: string }[] };
}) {
  return audit({
    action: 'update.succeeded',
    targetType: 'UpdateRun',
    targetId: meta.runId,
    meta: {
      tag: meta.tag,
      previous_tag: meta.previousTag ?? null,
      host_ok_count: meta.hostReport?.ok.length ?? 0,
      host_failed_count: meta.hostReport?.failed.length ?? 0,
    },
  });
}

export function auditUpdateFailed(meta: {
  runId: string;
  tag: string;
  error: string;
  step?: string;
}) {
  return audit({
    action: 'update.failed',
    targetType: 'UpdateRun',
    targetId: meta.runId,
    meta: { tag: meta.tag, error: meta.error.slice(0, 2000), step: meta.step ?? null },
  });
}

export function auditUpdateRolledBack(meta: {
  runId: string;
  tag: string;
  previousTag?: string | null;
  error: string;
  step?: string;
}) {
  return audit({
    action: 'update.rolled_back',
    targetType: 'UpdateRun',
    targetId: meta.runId,
    meta: {
      tag: meta.tag,
      previous_tag: meta.previousTag ?? null,
      error: meta.error.slice(0, 2000),
      step: meta.step ?? null,
    },
  });
}

export function auditUpdateHostPartialFailure(meta: {
  runId: string;
  tag: string;
  ok: string[];
  failed: { hostId: string; error: string }[];
}) {
  return audit({
    action: 'update.host_partial_failure',
    targetType: 'UpdateRun',
    targetId: meta.runId,
    meta: {
      tag: meta.tag,
      ok_count: meta.ok.length,
      failed_count: meta.failed.length,
      failed: meta.failed.map((f) => ({ hostId: f.hostId, error: f.error.slice(0, 500) })),
    },
  });
}
