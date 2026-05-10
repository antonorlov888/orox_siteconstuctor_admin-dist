-- v0.0.72 — operator kill switch for the auto-update timers.
-- Default true so existing customers keep the auto-update behaviour
-- they had before this column existed.
ALTER TABLE "AppSettings" ADD COLUMN "auto_updates_enabled" BOOLEAN NOT NULL DEFAULT true;
