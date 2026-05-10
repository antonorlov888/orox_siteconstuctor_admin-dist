-- v0.0.31 — store the exact serialized line bytes that were HMAC'd.
--
-- Why: meta_json is a JSONB column. Postgres normalizes key order, so
-- JSON.stringify(prismaReadResult) does NOT equal the original serialized
-- bytes a v0.0.30 writer fed into the HMAC. Without the exact bytes,
-- chain verification is impossible whenever meta has multiple keys.
--
-- v0.0.31+ rows write line_canonical = the exact JSON string that was
-- input to the chainMac() call. Verifier reads line_canonical and
-- recomputes HMAC(secret, prev_mac || '|' || line_canonical).
--
-- Backward-compat: v0.0.30 rows have line_canonical=NULL. The verifier
-- reports those as "legacy, MAC unverifiable" but still validates seq
-- monotonicity. Practically nobody is running v0.0.30 in production yet
-- (~30min between v0.0.30 and v0.0.31 ship); operators who care can wipe
-- the v0.0.30 rows and start fresh.

ALTER TABLE "AuditEvent" ADD COLUMN "line_canonical" TEXT;
