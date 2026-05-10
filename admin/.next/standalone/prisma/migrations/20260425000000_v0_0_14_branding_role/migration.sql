-- v0.0.14: introduce single-row AppSettings for operator-editable branding.
--
-- One row, id=1. Read via prisma.appSettings.upsert({ where: { id: 1 }, ... }).
-- PUT /api/settings/branding is superadmin-only and the only way to mutate.

CREATE TABLE "AppSettings" (
    "id"            INTEGER          NOT NULL DEFAULT 1,
    "product_name"  TEXT             NOT NULL DEFAULT 'SPV Admin',
    "primary_color" TEXT             NOT NULL DEFAULT '#0b5fff',
    "login_tagline" TEXT,
    "updated_at"    TIMESTAMP(3)     NOT NULL,

    CONSTRAINT "AppSettings_pkey" PRIMARY KEY ("id")
);

-- Seed the singleton row so prisma.appSettings.findUnique returns it on
-- every install. Safer than relying on upsert() alone.
INSERT INTO "AppSettings" ("id", "updated_at")
VALUES (1, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- On an existing install there is already at least one admin user (the
-- seed). Promote the oldest one to 'superadmin' so there's always a
-- user capable of managing others + editing branding after the upgrade.
-- Fresh installs never hit this (no users yet); seed-admin.ts also sets
-- role='superadmin' when creating the first user.
UPDATE "User"
   SET role = 'superadmin'
 WHERE id = (
    SELECT id FROM "User" ORDER BY created_at ASC LIMIT 1
 )
   AND NOT EXISTS (SELECT 1 FROM "User" WHERE role = 'superadmin');
