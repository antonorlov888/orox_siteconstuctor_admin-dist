-- Stage 2 (v0.2.2 + v0.2.3): combined migration for login history + email 2FA.
-- One file because the UI for "last login" (v0.2.2) ships alongside the 2FA
-- pending-step prompt (v0.2.3) and both depend on the same auth.ts hook.

-- LoginEvent: one row per authn attempt. encrypted_ip is AES-GCM bound to
-- AAD=user_id (per SECURITY.md I-5). ip_hash is an HMAC for the "familiar
-- IP?" lookup without needing to decrypt every row.
CREATE TABLE "LoginEvent" (
  "id"           TEXT NOT NULL,
  "user_id"      TEXT NOT NULL,
  "encrypted_ip" TEXT NOT NULL,
  "ip_hash"      TEXT NOT NULL,
  "ua_hash"      TEXT NOT NULL,
  "success"      BOOLEAN NOT NULL,
  "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "LoginEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LoginEvent_user_id_created_at_idx"
  ON "LoginEvent" ("user_id", "created_at");

CREATE INDEX "LoginEvent_user_id_ip_hash_idx"
  ON "LoginEvent" ("user_id", "ip_hash");

ALTER TABLE "LoginEvent"
  ADD CONSTRAINT "LoginEvent_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- TwoFactorSetting: one row per enrolled user. encrypted_seed is AES-GCM
-- bound to AAD=user_id.
CREATE TABLE "TwoFactorSetting" (
  "user_id"        TEXT NOT NULL,
  "enabled"        BOOLEAN NOT NULL DEFAULT false,
  "encrypted_seed" TEXT NOT NULL,
  "key_version"    INTEGER NOT NULL DEFAULT 1,
  "enrolled_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_used_at"   TIMESTAMP(3),

  CONSTRAINT "TwoFactorSetting_pkey" PRIMARY KEY ("user_id")
);

ALTER TABLE "TwoFactorSetting"
  ADD CONSTRAINT "TwoFactorSetting_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- TwoFactorChallenge: short-lived emailed codes. code_hash is bcrypt; the
-- (user_id, expires_at) index supports the "latest non-expired challenge"
-- query in verifyChallenge().
CREATE TABLE "TwoFactorChallenge" (
  "id"          TEXT NOT NULL,
  "user_id"     TEXT NOT NULL,
  "code_hash"   TEXT NOT NULL,
  "expires_at"  TIMESTAMP(3) NOT NULL,
  "consumed_at" TIMESTAMP(3),
  "attempts"    INTEGER NOT NULL DEFAULT 0,
  "ip"          TEXT NOT NULL,
  "created_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "TwoFactorChallenge_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TwoFactorChallenge_user_id_expires_at_idx"
  ON "TwoFactorChallenge" ("user_id", "expires_at");

ALTER TABLE "TwoFactorChallenge"
  ADD CONSTRAINT "TwoFactorChallenge_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
