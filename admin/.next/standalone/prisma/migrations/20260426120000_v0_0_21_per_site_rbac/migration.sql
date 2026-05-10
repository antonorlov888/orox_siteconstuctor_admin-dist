-- v0.0.21 / P1.11 — per-site RBAC grants
--
-- Backfill-safe:
--   * No User.role rewrite. Existing 'admin' rows keep full access (back-compat).
--   * 'operator' role is opt-in: superadmins promote a user to operator AND
--     issue per-host or per-site grants in the same UI flow.
--   * No grants populated automatically — operator-role users with zero
--     grants have zero access (safe-by-default deny).

CREATE TABLE "UserHostGrant" (
  "user_id"    TEXT NOT NULL,
  "host_id"    TEXT NOT NULL,
  "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "granted_by" TEXT,
  CONSTRAINT "UserHostGrant_pkey" PRIMARY KEY ("user_id", "host_id")
);

CREATE TABLE "UserSiteGrant" (
  "user_id"    TEXT NOT NULL,
  "host_id"    TEXT NOT NULL,
  "slug"       TEXT NOT NULL,
  "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "granted_by" TEXT,
  CONSTRAINT "UserSiteGrant_pkey" PRIMARY KEY ("user_id", "host_id", "slug")
);

CREATE INDEX "UserHostGrant_host_id_idx" ON "UserHostGrant"("host_id");
CREATE INDEX "UserSiteGrant_host_id_slug_idx" ON "UserSiteGrant"("host_id", "slug");

ALTER TABLE "UserHostGrant"
  ADD CONSTRAINT "UserHostGrant_user_id_fkey" FOREIGN KEY ("user_id")
  REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserHostGrant"
  ADD CONSTRAINT "UserHostGrant_host_id_fkey" FOREIGN KEY ("host_id")
  REFERENCES "HostVM"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserSiteGrant"
  ADD CONSTRAINT "UserSiteGrant_user_id_fkey" FOREIGN KEY ("user_id")
  REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserSiteGrant"
  ADD CONSTRAINT "UserSiteGrant_host_id_fkey" FOREIGN KEY ("host_id")
  REFERENCES "HostVM"("id") ON DELETE CASCADE ON UPDATE CASCADE;
