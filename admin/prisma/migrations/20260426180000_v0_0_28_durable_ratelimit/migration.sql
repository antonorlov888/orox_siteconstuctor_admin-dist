-- v0.0.28 / re-audit pass 5 — durable rate-limit + replay-nonce store
--
-- Replaces three in-memory rate-limit Maps with a single Postgres-backed
-- table. Restart no longer wipes attempt counters or replay nonces.

CREATE TABLE "RateLimitEvent" (
  "id"      TEXT NOT NULL,
  "bucket"  TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "ts"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "payload" TEXT,
  CONSTRAINT "RateLimitEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RateLimitEvent_bucket_subject_ts_idx"
  ON "RateLimitEvent"("bucket", "subject", "ts");
