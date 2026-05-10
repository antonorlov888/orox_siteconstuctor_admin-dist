-- F-05: account lockout columns on User
ALTER TABLE "User" ADD COLUMN "failed_attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "locked_until" TIMESTAMP(3);

-- F-01: SSH host key fingerprint stored on HostVM (TOFU on first connect).
ALTER TABLE "HostVM" ADD COLUMN "host_key_fingerprint" TEXT;

-- F-04: expected upstream commit SHA for host-api self-update verification.
ALTER TABLE "HostVM" ADD COLUMN "expected_commit" TEXT;
