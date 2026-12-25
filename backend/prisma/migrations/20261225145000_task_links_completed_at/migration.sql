ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "completed_at" TIMESTAMP(3);

UPDATE "tasks"
SET "completed_at" = "updated_at"
WHERE "status" = 'DONE' AND "completed_at" IS NULL;

CREATE INDEX IF NOT EXISTS "tasks_team_id_status_completed_at_idx"
  ON "tasks"("team_id", "status", "completed_at");

ALTER TYPE "TaskActivityAction" ADD VALUE IF NOT EXISTS 'LINK_ADDED';
ALTER TYPE "TaskActivityAction" ADD VALUE IF NOT EXISTS 'LINK_REMOVED';

CREATE TABLE IF NOT EXISTS "TaskLink" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "task_id" UUID NOT NULL,
  "label" VARCHAR(100) NOT NULL,
  "url" VARCHAR(2048) NOT NULL,
  "provider" VARCHAR(20) NOT NULL,
  "created_by_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TaskLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TaskLink_task_id_fkey"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TaskLink_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "TaskLink_task_id_created_at_idx"
  ON "TaskLink"("task_id", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "TaskLink_task_id_url_key"
  ON "TaskLink"("task_id", "url");
