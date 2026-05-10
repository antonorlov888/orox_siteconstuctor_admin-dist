-- Stage 1: auto-update queue.
-- One row per update attempt. Webhook + poll fallback enqueue rows with
-- status='queued'; the update-runner systemd timer advances them through
-- running -> succeeded/failed/rolled_back.

CREATE TABLE "UpdateRun" (
  "id"               TEXT NOT NULL,
  "tag"              TEXT NOT NULL,
  "source"           TEXT NOT NULL,
  "status"           TEXT NOT NULL DEFAULT 'queued',
  "started_at"       TIMESTAMP(3),
  "finished_at"      TIMESTAMP(3),
  "error"            TEXT,
  "rolled_back"      BOOLEAN NOT NULL DEFAULT false,
  "previous_tag"     TEXT,
  "host_report_json" JSONB,
  "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "UpdateRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "UpdateRun_status_created_at_idx"
  ON "UpdateRun" ("status", "created_at");
