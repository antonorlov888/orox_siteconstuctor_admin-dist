-- v0.0.35 — IdP federation: SAML 2.0 + OIDC. Auditor's #1-2.
--
-- Single-row config (id=1) holding the customer's IdP details. Banks
-- bring their own IdP (Okta, Azure AD, Ping, Keycloak); we never see
-- their user database. JIT provisioning creates a User row on first
-- successful assertion; group/claim mapping populates User.role.
--
-- Why one row, not many? Phase 1 customers are single-tenant deployments
-- (one admin VM = one bank). Multi-IdP per VM is v0.0.40+ when we add
-- per-tenant Postgres schemas (#31).

CREATE TABLE "IdpConfig" (
  "id"                   INTEGER PRIMARY KEY DEFAULT 1,
  -- 'saml' or 'oidc' — only one mode active at a time. Both off ⇒
  -- local-password-only login (today's behaviour).
  "mode"                 TEXT NOT NULL DEFAULT 'off',
  -- SAML fields:
  "saml_entry_point"     TEXT,
  "saml_issuer"          TEXT,
  "saml_idp_cert"        TEXT,
  "saml_logout_url"      TEXT,
  "saml_want_assertions_signed" BOOLEAN NOT NULL DEFAULT TRUE,
  -- OIDC fields:
  "oidc_issuer_url"      TEXT,
  "oidc_client_id"       TEXT,
  -- AES-GCM ciphertext, AAD = 'idp_config|oidc_secret'.
  "oidc_client_secret_encrypted" TEXT,
  "oidc_redirect_uri"    TEXT,
  -- Common:
  -- JIT provisioning allowlist: comma-separated email domains. Empty ⇒
  -- accept any domain the IdP asserts.
  "jit_allowed_domains"  TEXT,
  -- Group claim → role map. JSON: { "BankAdmins": "superadmin", ... }.
  "group_role_map"       JSONB,
  "key_version"          INTEGER NOT NULL DEFAULT 1,
  "updated_at"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by_user_id"   TEXT,
  CONSTRAINT "IdpConfig_singleton" CHECK (id = 1)
);

-- v0.0.35 — record per-user IdP provenance. A User row created via JIT
-- has external_idp_subject populated; rotating from local password to
-- SAML is recorded by promoting the existing row.
ALTER TABLE "User" ADD COLUMN "external_idp_subject" TEXT;
ALTER TABLE "User" ADD COLUMN "external_idp_mode"    TEXT;
CREATE INDEX "User_external_idp_subject_idx" ON "User"("external_idp_subject");
