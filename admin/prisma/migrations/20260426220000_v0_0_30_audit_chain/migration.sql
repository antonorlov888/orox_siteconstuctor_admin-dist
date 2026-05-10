-- v0.0.30 — admin AuditEvent HMAC hash chain
--
-- Add chain_seq + prev_mac + mac. Backward-compat: old rows keep NULL
-- and the verifier walks from the first non-null seq. New rows compute
-- mac = HMAC(secret, prev_mac || JSON(this_row)).

ALTER TABLE "AuditEvent" ADD COLUMN "chain_seq"  BIGINT;
ALTER TABLE "AuditEvent" ADD COLUMN "prev_mac"   TEXT;
ALTER TABLE "AuditEvent" ADD COLUMN "mac"        TEXT;

CREATE INDEX "AuditEvent_chain_seq_idx" ON "AuditEvent"("chain_seq");
