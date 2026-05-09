-- v0.0.48 — operator-uploaded favicon (data URI) for admin Branding.
-- Nullable; when null the default /favicon.svg ships from admin/public.
ALTER TABLE "AppSettings" ADD COLUMN "favicon_data_uri" TEXT;
