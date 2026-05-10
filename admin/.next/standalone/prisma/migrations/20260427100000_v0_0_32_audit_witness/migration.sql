-- v0.0.32 — Ed25519 chain-witness signature on every AuditEvent row.
--
-- Threat closed: leak of FF_AUDIT_SECRET alone is no longer enough to
-- re-anchor the audit chain. Re-anchoring also requires the witness
-- private key, which lives in a SEPARATE provider — KMS / HSM / a
-- physically-airgapped offline copy — and is referenced by FF_AUDIT_WITNESS_KEY.
--
-- The witness public key is bundled into release tarballs at
-- admin/keys/audit-witness.pub.ed25519 so the verifier (and any external
-- auditor) can validate signatures without phoning home.
--
-- Backward-compat: pre-v0.0.32 rows have witness_sig=NULL. The verifier
-- reports those as "unsigned legacy"; they pass HMAC verification but
-- not signature verification. Operators can backfill by replaying the
-- chain with `npm run audit:rewitness` after configuring the key.

ALTER TABLE "AuditEvent" ADD COLUMN "witness_sig" TEXT;
ALTER TABLE "AuditEvent" ADD COLUMN "witness_key_id" TEXT;
