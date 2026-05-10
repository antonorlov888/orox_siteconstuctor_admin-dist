-- v0.0.38 — JIT (just-in-time) approval for destructive host actions.
-- Auditor's #36.
--
-- 4-eyes pattern: actor opens an approval request; a different superadmin
-- approves; the approval is single-use and time-boxed. host-client.ts
-- requires an approval token in addition to bearer auth on routes
-- listed in the JIT_ENFORCED_ROUTES set.
--
-- Routes initially gated:
--   POST /self-update
--   DELETE /sites/:slug
--   POST /hosts/:id/rotate-credentials
--
-- The approval row is HMAC-chained into the audit log via
-- `audit.action='jit.approved' / 'jit.requested' / 'jit.consumed'`.

CREATE TABLE "JitApproval" (
  "id"                TEXT PRIMARY KEY,
  "requested_by"      TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "approved_by"       TEXT REFERENCES "User"("id") ON DELETE SET NULL,
  "approved_at"       TIMESTAMP(3),
  "consumed_at"       TIMESTAMP(3),
  "denied_at"         TIMESTAMP(3),
  "expires_at"        TIMESTAMP(3) NOT NULL,
  "scope_kind"        TEXT NOT NULL,
  "scope_value"       TEXT NOT NULL,
  "action"            TEXT NOT NULL,
  "justification"     TEXT,
  "created_at"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "JitApproval_requested_by_idx" ON "JitApproval"("requested_by");
CREATE INDEX "JitApproval_expires_at_idx" ON "JitApproval"("expires_at");
CREATE INDEX "JitApproval_action_idx" ON "JitApproval"("action");
