ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "priority" VARCHAR(50) NOT NULL DEFAULT 'MEDIUM',
  ADD COLUMN IF NOT EXISTS "due_date" DATE;

ALTER TABLE "Notification"
  ADD COLUMN IF NOT EXISTS "task_id" UUID;

DO $$ BEGIN
  ALTER TABLE "Notification" ADD CONSTRAINT "Notification_task_id_fkey"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "Notification_task_id_idx"
  ON "Notification"("task_id");

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_COMMENT';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_MENTION';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_ASSIGNED';

DO $$ BEGIN
  CREATE TYPE "TaskActivityAction" AS ENUM (
    'TASK_CREATED',
    'STATUS_CHANGED',
    'ASSIGNEE_CHANGED',
    'PRIORITY_CHANGED',
    'DUE_DATE_CHANGED',
    'TITLE_CHANGED',
    'DESCRIPTION_UPDATED'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "TaskComment" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "task_id" UUID NOT NULL,
  "author_id" UUID,
  "body" VARCHAR(2000) NOT NULL,
  "edited_at" TIMESTAMP(3),
  "deleted_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TaskComment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TaskComment_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TaskComment_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "TaskComment_task_id_created_at_id_idx"
  ON "TaskComment"("task_id", "created_at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "TaskComment_task_id_deleted_at_idx"
  ON "TaskComment"("task_id", "deleted_at");

CREATE TABLE IF NOT EXISTS "TaskActivity" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "task_id" UUID NOT NULL,
  "actor_id" UUID,
  "action" "TaskActivityAction" NOT NULL,
  "metadata" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TaskActivity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TaskActivity_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TaskActivity_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "TaskActivity_task_id_created_at_id_idx"
  ON "TaskActivity"("task_id", "created_at" DESC, "id" DESC);
