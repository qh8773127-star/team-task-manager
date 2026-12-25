ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "position" DOUBLE PRECISION NOT NULL DEFAULT 1024;

WITH ranked AS (
  SELECT "id",
         ROW_NUMBER() OVER (
           PARTITION BY "team_id", "status"
           ORDER BY "created_at" ASC, "id" ASC
         ) * 1024.0 AS new_pos
  FROM "tasks"
)
UPDATE "tasks" t
SET "position" = ranked.new_pos
FROM ranked
WHERE t."id" = ranked."id";

CREATE INDEX IF NOT EXISTS "tasks_team_id_status_position_id_idx"
  ON "tasks"("team_id", "status", "position", "id");
