CREATE TABLE IF NOT EXISTS "TeamShareLink" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "team_id" UUID NOT NULL,
  "label" VARCHAR(80) NOT NULL,
  "token_hash" TEXT NOT NULL,
  "created_by_id" UUID,
  "expires_at" TIMESTAMP(3),
  "revoked_at" TIMESTAMP(3),
  "show_subtask_progress" BOOLEAN NOT NULL DEFAULT true,
  "show_assignee_names" BOOLEAN NOT NULL DEFAULT false,
  "view_count" INTEGER NOT NULL DEFAULT 0,
  "last_viewed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TeamShareLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TeamShareLink_team_id_fkey"
    FOREIGN KEY ("team_id") REFERENCES "teams"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TeamShareLink_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "TeamShareLink_token_hash_key"
  ON "TeamShareLink"("token_hash");
CREATE INDEX IF NOT EXISTS "TeamShareLink_team_id_revoked_at_created_at_idx"
  ON "TeamShareLink"("team_id", "revoked_at", "created_at");
CREATE INDEX IF NOT EXISTS "TeamShareLink_expires_at_idx"
  ON "TeamShareLink"("expires_at");
