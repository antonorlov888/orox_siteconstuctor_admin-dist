-- v0.0.75 — host-side LE cert expiry telemetry. Populated by host-api
-- /capabilities response, sourced from the daily ff-cert-check timer.

ALTER TABLE "HostVM" ADD COLUMN "cert_expires_at" TIMESTAMP(3);
ALTER TABLE "HostVM" ADD COLUMN "cert_min_days_remaining" INTEGER;
ALTER TABLE "HostVM" ADD COLUMN "cert_checked_at" TIMESTAMP(3);
