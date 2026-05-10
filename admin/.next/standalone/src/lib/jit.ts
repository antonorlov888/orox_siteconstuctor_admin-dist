/**
 * v0.0.38 — JIT (just-in-time) 4-eyes approval. Auditor's #36.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Customer-side. The vendor (NexaXT) ships the workflow primitives;
 *   the customer's superadmins enforce dual control over destructive
 *   actions. v0.0.38 covers the lib + audit hooks; v0.0.39 lands the UI.
 *
 * Rules:
 *   - The REQUESTER cannot also be the approver.
 *   - Approvals expire after FF_JIT_TTL_MIN minutes (default 30).
 *   - Single-use: consumed_at flips to now() the moment the gated route
 *     runs; subsequent retries refuse.
 *   - Denied approvals stay in the table for forensic review; they
 *     don't tie up the row.
 *
 * Gated actions (FF_JIT_REQUIRED=1 enforces; default off):
 *   site.delete
 *   host.rotate_credentials
 *   self-update
 *   host.remove
 */

import { prisma } from './db';
import { audit } from './audit';

export type JitAction =
  | 'site.delete'
  | 'host.rotate_credentials'
  | 'self-update'
  | 'host.remove';

export interface RequestParams {
  requestedBy: string;
  scopeKind: 'host' | 'site' | 'fleet';
  scopeValue: string;
  action: JitAction;
  justification?: string;
}

export function isJitRequired(): boolean {
  return process.env.FF_JIT_REQUIRED === '1';
}

function ttlMs(): number {
  const m = Number(process.env.FF_JIT_TTL_MIN ?? 30);
  return (Number.isFinite(m) && m > 0 ? m : 30) * 60 * 1000;
}

export async function requestApproval(p: RequestParams): Promise<{ id: string }> {
  const row = await prisma.jitApproval.create({
    data: {
      requested_by: p.requestedBy,
      scope_kind: p.scopeKind,
      scope_value: p.scopeValue,
      action: p.action,
      justification: p.justification ?? null,
      expires_at: new Date(Date.now() + ttlMs()),
    },
  });
  await audit({
    actorUserId: p.requestedBy,
    action: 'rbac.grant', // closest existing AuditAction
    targetType: 'JitApproval',
    targetId: row.id,
    meta: {
      jit_event: 'requested',
      action: p.action,
      scope_kind: p.scopeKind,
      scope_value: p.scopeValue,
      justification: p.justification ?? null,
    },
  });
  return { id: row.id };
}

export async function approve(approvalId: string, approverId: string): Promise<
  { ok: true } | { ok: false; reason: string }
> {
  const row = await prisma.jitApproval.findUnique({ where: { id: approvalId } });
  if (!row) return { ok: false, reason: 'not_found' };
  if (row.consumed_at) return { ok: false, reason: 'already_consumed' };
  if (row.denied_at) return { ok: false, reason: 'denied' };
  if (row.expires_at.getTime() < Date.now()) return { ok: false, reason: 'expired' };
  if (row.approved_by) return { ok: false, reason: 'already_approved' };
  if (row.requested_by === approverId) return { ok: false, reason: 'self_approval_forbidden' };
  await prisma.jitApproval.update({
    where: { id: approvalId },
    data: { approved_by: approverId, approved_at: new Date() },
  });
  await audit({
    actorUserId: approverId,
    action: 'rbac.grant',
    targetType: 'JitApproval',
    targetId: approvalId,
    meta: { jit_event: 'approved', action: row.action },
  });
  return { ok: true };
}

export async function deny(approvalId: string, approverId: string, reason?: string): Promise<
  { ok: true } | { ok: false; reason: string }
> {
  const row = await prisma.jitApproval.findUnique({ where: { id: approvalId } });
  if (!row) return { ok: false, reason: 'not_found' };
  if (row.consumed_at || row.denied_at) return { ok: false, reason: 'already_resolved' };
  if (row.requested_by === approverId) return { ok: false, reason: 'self_deny_forbidden' };
  await prisma.jitApproval.update({
    where: { id: approvalId },
    data: { denied_at: new Date(), approved_by: approverId },
  });
  await audit({
    actorUserId: approverId,
    action: 'rbac.revoke',
    targetType: 'JitApproval',
    targetId: approvalId,
    meta: { jit_event: 'denied', reason: reason ?? null },
  });
  return { ok: true };
}

/**
 * Consume an approval at the destructive route entry point. Returns
 * { ok: true } when the approval is fresh + matches scope/action.
 */
export async function consume(args: {
  action: JitAction;
  scopeKind: 'host' | 'site' | 'fleet';
  scopeValue: string;
  actorUserId: string;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!isJitRequired()) return { ok: true };
  const candidate = await prisma.jitApproval.findFirst({
    where: {
      requested_by: args.actorUserId,
      action: args.action,
      scope_kind: args.scopeKind,
      scope_value: args.scopeValue,
      approved_at: { not: null },
      consumed_at: null,
      denied_at: null,
      expires_at: { gt: new Date() },
    },
    orderBy: { approved_at: 'desc' },
  });
  if (!candidate) return { ok: false, reason: 'no_valid_approval' };
  await prisma.jitApproval.update({
    where: { id: candidate.id },
    data: { consumed_at: new Date() },
  });
  await audit({
    actorUserId: args.actorUserId,
    action: 'rbac.grant',
    targetType: 'JitApproval',
    targetId: candidate.id,
    meta: { jit_event: 'consumed', action: args.action },
  });
  return { ok: true };
}
