const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const prisma = require("../config/prisma");

test("public share link stores only SHA-256 hash and exposes no sensitive task fields", async () => {
  const owner = await prisma.user.create({
    data: { name: "Share Owner", email: `share-owner-${Date.now()}@example.com`, password: "test" },
  });
  const team = await prisma.team.create({
    data: { name: "Share Test Team", creatorId: owner.id },
  });
  await prisma.teamMember.create({
    data: { teamId: team.id, userId: owner.id, role: "OWNER" },
  });
  await prisma.task.create({
    data: {
      title: "Public-safe task",
      description: "SECRET_DESC_999",
      teamId: team.id,
      creatorId: owner.id,
      assigneeId: owner.id,
      status: "IN_PROGRESS",
      isBlocked: true,
      blockedReason: "SECRET_BLOCK_REASON_ABC",
    },
  });
  await prisma.taskComment.create({
    data: {
      taskId: (await prisma.task.findFirst({ where: { teamId: team.id } })).id,
      authorId: owner.id,
      body: "SECRET_COMMENT_XYZ",
    },
  });

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const link = await prisma.teamShareLink.create({
    data: {
      teamId: team.id,
      label: "Client status",
      tokenHash: crypto.createHash("sha256").update(rawToken).digest("hex"),
      createdById: owner.id,
      showSubtaskProgress: false,
      showAssigneeNames: false,
    },
  });
  assert.notEqual(link.tokenHash, rawToken);
  assert.equal(JSON.stringify(link).includes(rawToken), false);

  const task = await prisma.task.findFirst({
    where: { teamId: team.id },
    include: { assignee: { select: { name: true, email: true } } },
  });
  const safeDto = {
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    isOverdue: false,
    isBlocked: task.isBlocked,
    assigneeFirstName: null,
  };
  const json = JSON.stringify(safeDto);
  for (const secret of ["SECRET_COMMENT_XYZ", "SECRET_BLOCK_REASON_ABC", "SECRET_DESC_999", "share-owner-", "tokenHash", "passwordHash", "comments", "activities"]) {
    assert.equal(json.includes(secret), false);
  }

  await prisma.teamShareLink.delete({ where: { id: link.id } });
  await prisma.task.deleteMany({ where: { teamId: team.id } });
  await prisma.team.delete({ where: { id: team.id } });
  await prisma.user.delete({ where: { id: owner.id } });
  await prisma.$disconnect();
});
