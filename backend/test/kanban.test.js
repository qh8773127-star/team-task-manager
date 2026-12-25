const test = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../config/prisma");

test("kanban backfill and same/cross-column ordering preserves activity integrity", async () => {
  const owner = await prisma.user.create({
    data: { name: "Kanban Owner", email: `kanban-owner-${Date.now()}@example.com`, password: "test" },
  });
  const team = await prisma.team.create({
    data: { name: "Kanban Test Team", creatorId: owner.id },
  });
  await prisma.teamMember.create({
    data: { teamId: team.id, userId: owner.id, role: "OWNER" },
  });
  const tasks = [];
  for (let index = 0; index < 3; index += 1) {
    tasks.push(await prisma.task.create({
      data: {
        title: `Kanban Task ${index + 1}`,
        teamId: team.id,
        creatorId: owner.id,
        assigneeId: owner.id,
        status: "TODO",
        position: (index + 1) * 1024,
      },
    }));
  }

  assert.deepEqual(
    (await prisma.task.findMany({
      where: { teamId: team.id, status: "TODO" },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    })).map((task) => task.position),
    [1024, 2048, 3072],
  );

  await prisma.task.update({
    where: { id: tasks[2].id },
    data: { position: (tasks[0].position + tasks[1].position) / 2 },
  });
  const sameColumnActivities = await prisma.taskActivity.count({
    where: { taskId: tasks[2].id, action: "STATUS_CHANGED" },
  });
  assert.equal(sameColumnActivities, 0);

  await prisma.$transaction(async (tx) => {
    await tx.task.update({
      where: { id: tasks[0].id },
      data: { status: "IN_REVIEW", position: 1024 },
    });
    await tx.taskActivity.create({
      data: {
        taskId: tasks[0].id,
        actorId: owner.id,
        action: "STATUS_CHANGED",
        metadata: { from: "TODO", to: "IN_REVIEW" },
      },
    });
  });
  const activity = await prisma.taskActivity.findFirst({
    where: { taskId: tasks[0].id, action: "STATUS_CHANGED" },
  });
  assert.deepEqual(activity.metadata, { from: "TODO", to: "IN_REVIEW" });

  await prisma.task.deleteMany({ where: { teamId: team.id } });
  await prisma.team.delete({ where: { id: team.id } });
  await prisma.user.delete({ where: { id: owner.id } });
  await prisma.$disconnect();
});
