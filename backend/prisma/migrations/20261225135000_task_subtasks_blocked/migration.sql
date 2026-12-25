ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "is_blocked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "blocked_reason" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "blocked_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "blocked_by_id" UUID;

DO $$ BEGIN
  ALTER TABLE "tasks" ADD CONSTRAINT "tasks_blocked_by_id_fkey"
    FOREIGN KEY ("blocked_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "tasks_team_id_is_blocked_idx"
  ON "tasks"("team_id", "is_blocked");

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_BLOCKED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_UNBLOCKED';
ALTER TYPE "TaskActivityAction" ADD VALUE IF NOT EXISTS 'TASK_BLOCKED';
ALTER TYPE "TaskActivityAction" ADD VALUE IF NOT EXISTS 'TASK_UNBLOCKED';
ALTER TYPE "TaskActivityAction" ADD VALUE IF NOT EXISTS 'SUBTASK_ADDED';
ALTER TYPE "TaskActivityAction" ADD VALUE IF NOT EXISTS 'SUBTASK_COMPLETED';
ALTER TYPE "TaskActivityAction" ADD VALUE IF NOT EXISTS 'SUBTASK_REOPENED';
ALTER TYPE "TaskActivityAction" ADD VALUE IF NOT EXISTS 'SUBTASK_REMOVED';

CREATE TABLE IF NOT EXISTS "TaskSubtask" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "task_id" UUID NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "is_completed" BOOLEAN NOT NULL DEFAULT false,
  "completed_at" TIMESTAMP(3),
  "completed_by_id" UUID,
  "position" DOUBLE PRECISION NOT NULL DEFAULT 1024,
  "created_by_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TaskSubtask_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TaskSubtask_task_id_fkey"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TaskSubtask_completed_by_id_fkey"
    FOREIGN KEY ("completed_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "TaskSubtask_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "TaskSubtask_task_id_position_id_idx"
  ON "TaskSubtask"("task_id", "position", "id");
