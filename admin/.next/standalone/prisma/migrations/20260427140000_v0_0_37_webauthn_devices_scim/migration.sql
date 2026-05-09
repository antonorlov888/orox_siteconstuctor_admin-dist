-- v0.0.37 — WebAuthn passkeys, device-bound sessions, SCIM provisioning.
-- Auditor's #6, #8, #3.

-- WebAuthn / FIDO2 credentials. Each user can register multiple authenticators
-- (laptop Touch ID + roaming security key + phone passkey).
CREATE TABLE "WebAuthnCredential" (
  "id"                  TEXT PRIMARY KEY,
  "user_id"             TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "credential_id"       TEXT NOT NULL,
  "public_key"          BYTEA NOT NULL,
  "counter"             BIGINT NOT NULL DEFAULT 0,
  "transports"          TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "device_label"        TEXT NOT NULL DEFAULT 'unnamed device',
  "backup_eligible"     BOOLEAN NOT NULL DEFAULT FALSE,
  "backup_state"        BOOLEAN NOT NULL DEFAULT FALSE,
  "aaguid"              TEXT,
  "created_at"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_used_at"        TIMESTAMP(3)
);
CREATE UNIQUE INDEX "WebAuthnCredential_credential_id_key" ON "WebAuthnCredential"("credential_id");
CREATE INDEX "WebAuthnCredential_user_id_idx" ON "WebAuthnCredential"("user_id");

-- WebAuthn challenge buffer — one row per pending registration / authentication.
-- TTL: 5 min, cleaned by a cron sweep + on-success delete.
CREATE TABLE "WebAuthnChallenge" (
  "id"          TEXT PRIMARY KEY,
  "user_id"     TEXT REFERENCES "User"("id") ON DELETE CASCADE,
  "kind"        TEXT NOT NULL,  -- 'registration' | 'authentication'
  "challenge"   TEXT NOT NULL,
  "expires_at"  TIMESTAMP(3) NOT NULL,
  "created_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "WebAuthnChallenge_user_id_kind_idx" ON "WebAuthnChallenge"("user_id", "kind");
CREATE INDEX "WebAuthnChallenge_expires_at_idx" ON "WebAuthnChallenge"("expires_at");

-- v0.0.37 — device-bound sessions. Auditor's #8.
-- Each successful login mints a row keyed by JWT jti. The middleware checks
-- ua_hash + ip_class on every request; mismatch invalidates the session.
CREATE TABLE "DeviceSession" (
  "jti"            TEXT PRIMARY KEY,
  "user_id"        TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "ua_hash"        TEXT NOT NULL,
  "ip_class"       TEXT NOT NULL,
  "first_ip"       TEXT,
  "user_agent"     TEXT,
  "via"            TEXT NOT NULL DEFAULT 'password',  -- 'password' | 'saml' | 'oidc' | 'webauthn'
  "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_seen_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at"     TIMESTAMP(3)
);
CREATE INDEX "DeviceSession_user_id_idx" ON "DeviceSession"("user_id");
CREATE INDEX "DeviceSession_revoked_at_idx" ON "DeviceSession"("revoked_at");

-- v0.0.37 — SCIM provisioning state. Auditor's #3.
-- Tracks SCIM-imported users so we can link them back to the IdP-side ID
-- and tell joiner/mover/leaver events apart from local-admin user.add.
ALTER TABLE "User" ADD COLUMN "scim_external_id" TEXT;
ALTER TABLE "User" ADD COLUMN "scim_active"      BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE "User" ADD COLUMN "scim_last_sync_at" TIMESTAMP(3);
CREATE INDEX "User_scim_external_id_idx" ON "User"("scim_external_id");

-- v0.0.37 — anomaly-detection state. Stores the rolling 1-hour failure
-- window per IP/user so we can fire `anomaly.*` audit events without
-- re-counting the AuditEvent table on every request.
CREATE TABLE "AnomalyState" (
  "key"            TEXT PRIMARY KEY,    -- e.g. 'failed_login_burst:1.2.3.4' or 'off_hours_deploy:user-id'
  "metric"         TEXT NOT NULL,       -- 'failed_login_burst' | 'off_hours_deploy' | 'bearer_rotation_storm'
  "count"          INTEGER NOT NULL DEFAULT 0,
  "window_start"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_event_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "fired_at"       TIMESTAMP(3),
  "meta_json"      JSONB
);
CREATE INDEX "AnomalyState_metric_idx" ON "AnomalyState"("metric");
