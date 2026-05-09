-- v0.0.67 — per-admin site visibility ACL.
--
-- Adds User.acl_mode. New users default to 'strict' (only see hosts/sites
-- explicitly granted via UserHostGrant / UserSiteGrant). Existing users at
-- migration time are backfilled to 'legacy_full' so this release does NOT
-- silently lock anyone out of the dashboard. Operators flip individual
-- users to 'strict' from the user-edit page after granting access.

ALTER TABLE "User" ADD COLUMN "acl_mode" TEXT NOT NULL DEFAULT 'strict';

-- Backfill: every row already in the table at this point predates the
-- feature, so preserve their full-access behaviour.
UPDATE "User" SET "acl_mode" = 'legacy_full';
