CREATE TYPE "TeamRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');
CREATE TYPE "TeamInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED', 'EXPIRED');
CREATE TYPE "NotificationType" AS ENUM ('TEAM_INVITE', 'TEAM_INVITE_ACCEPTED', 'TEAM_INVITE_REJECTED', 'TEAM_INVITE_REVOKED');

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "email_verified" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "team_members"
  ADD COLUMN IF NOT EXISTS "role" "TeamRole" NOT NULL DEFAULT 'MEMBER',
  ADD COLUMN IF NOT EXISTS "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "team_members" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "team_members"
  ALTER COLUMN "role" TYPE "TeamRole"
  USING "role"::text::"TeamRole";
ALTER TABLE "team_members" ALTER COLUMN "role" SET DEFAULT 'MEMBER';

UPDATE "team_members" tm
SET "role" = 'OWNER'
FROM "teams" t
WHERE tm."team_id" = t."id" AND tm."user_id" = t."creator_id";

CREATE TABLE "TeamInvitation" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "team_id" UUID NOT NULL,
  "inviter_id" UUID,
  "invitee_user_id" UUID,
  "invitee_email" VARCHAR(254) NOT NULL,
  "role" "TeamRole" NOT NULL,
  "token_hash" TEXT NOT NULL,
  "status" "TeamInvitationStatus" NOT NULL DEFAULT 'PENDING',
  "expires_at" TIMESTAMP(3) NOT NULL,
  "responded_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TeamInvitation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TeamInvitation_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "TeamInvitation_inviter_id_fkey" FOREIGN KEY ("inviter_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "TeamInvitation_invitee_user_id_fkey" FOREIGN KEY ("invitee_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "TeamInvitation_token_hash_key" ON "TeamInvitation"("token_hash");
CREATE INDEX "TeamInvitation_invitee_email_status_idx" ON "TeamInvitation"("invitee_email", "status");
CREATE INDEX "TeamInvitation_invitee_user_id_status_idx" ON "TeamInvitation"("invitee_user_id", "status");
CREATE INDEX "TeamInvitation_team_id_created_at_idx" ON "TeamInvitation"("team_id", "created_at");
CREATE UNIQUE INDEX "team_invitations_one_pending_per_team_email"
  ON "TeamInvitation" ("team_id", "invitee_email")
  WHERE "status" = 'PENDING';
CREATE INDEX "team_invitations_pending_expiry_idx"
  ON "TeamInvitation" ("expires_at")
  WHERE "status" = 'PENDING';

CREATE TABLE "Notification" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "type" "NotificationType" NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "is_read" BOOLEAN NOT NULL DEFAULT false,
  "read_at" TIMESTAMP(3),
  "invitation_id" UUID,
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Notification_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "TeamInvitation"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "Notification_user_id_is_read_created_at_idx"
  ON "Notification"("user_id", "is_read", "created_at" DESC);
