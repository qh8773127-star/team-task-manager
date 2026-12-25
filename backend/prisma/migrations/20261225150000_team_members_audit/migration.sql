ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TEAM_ROLE_CHANGED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TEAM_REMOVED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TEAM_OWNERSHIP_TRANSFERRED';

CREATE TABLE IF NOT EXISTS "TeamAuditLog" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "team_id" UUID NOT NULL,
  "actor_id" UUID,
  "target_user_id" UUID,
  "action" VARCHAR(80) NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "ip_address" VARCHAR(64),
  "user_agent" VARCHAR(200),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TeamAuditLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TeamAuditLog_team_id_fkey"
    FOREIGN KEY ("team_id") REFERENCES "teams"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TeamAuditLog_actor_id_fkey"
    FOREIGN KEY ("actor_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "TeamAuditLog_target_user_id_fkey"
    FOREIGN KEY ("target_user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "TeamAuditLog_team_id_created_at_id_idx"
  ON "TeamAuditLog"("team_id", "created_at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "TeamAuditLog_team_id_action_created_at_idx"
  ON "TeamAuditLog"("team_id", "action", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "TeamAuditLog_team_id_actor_id_idx"
  ON "TeamAuditLog"("team_id", "actor_id");
