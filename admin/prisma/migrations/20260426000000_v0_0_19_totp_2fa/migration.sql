-- v0.0.19 / P1.10 — TOTP 2FA (RFC 6238) + one-time recovery codes
--
-- Backfill-safe:
--   * mode defaults to 'email' for every existing TwoFactorSetting row
--     (no behavioural change for existing enrolled users).
--   * recovery_codes_hash defaults to NULL — no recovery codes for legacy
--     email-mode enrollments (operator can disable + re-enroll to get them).
--
-- After this migration:
--   * Existing email-mode users continue to work unchanged.
--   * New enrollments via /api/auth/2fa/totp/enroll are mode='totp'.
--   * Verification flow dispatches on `mode` (twofa.ts:verifyChallenge).

ALTER TABLE "TwoFactorSetting" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'email';
ALTER TABLE "TwoFactorSetting" ADD COLUMN "recovery_codes_hash" TEXT;
