const test = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../config/prisma");

test("task comments and activity keep plain text and support author/delete safety", async () => {
  const owner = await prisma.user.create({
    data: { name: "Comment Owner", email: `comment-owner-${Date.now()}@example.com`, password: "test" },
  });
  const member = await prisma.user.create({
    data: { name: "Comment Member", email: `comment-member-${Date.now()}@example.com`, password: "test" },
  });
  const team = await prisma.team.create({
    data: { name: "Comments Test Team", creatorId: owner.id },
  });
  await prisma.teamMember.createMany({
    data: [
      { teamId: team.id, userId: owner.id, role: "OWNER" },
      { teamId: team.id, userId: member.id, role: "MEMBER" },
    ],
  });
  const task = await prisma.task.create({
    data: { title: "Comment test task", teamId: team.id, creatorId: owner.id, assigneeId: member.id },
  });
  await prisma.taskActivity.create({
    data: { taskId: task.id, actorId: owner.id, action: "TASK_CREATED", metadata: { title: task.title, status: task.status } },
  });
  const commentBody = "<script>alert(1)</script>";
  const comment = await prisma.taskComment.create({
    data: { taskId: task.id, authorId: member.id, body: commentBody },
  });
  assert.equal(comment.body, commentBody);
  assert.equal(comment.deletedAt, null);

  await prisma.taskComment.update({
    where: { id: comment.id },
    data: { deletedAt: new Date() },
  });
  const visible = await prisma.taskComment.findMany({
    where: { taskId: task.id, deletedAt: null },
  });
  assert.equal(visible.some((item) => item.id === comment.id), false);

  await prisma.task.delete({ where: { id: task.id } });
  await prisma.team.delete({ where: { id: team.id } });
  await prisma.user.deleteMany({
    where: { id: { in: [owner.id, member.id] } },
  });
  await prisma.$disconnect();
});
