const test = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../config/prisma");
const { getSubtaskProgressMap } = require("../utils/subtaskProgress");

test("blocked task lifecycle and subtask progress stay consistent", async () => {
  const owner = await prisma.user.create({
    data: { name: "Checklist Owner", email: `checklist-owner-${Date.now()}@example.com`, password: "test" },
  });
  const team = await prisma.team.create({
    data: { name: "Checklist Test Team", creatorId: owner.id },
  });
  await prisma.teamMember.create({
    data: { teamId: team.id, userId: owner.id, role: "OWNER" },
  });
  const task = await prisma.task.create({
    data: {
      title: "Checklist task",
      teamId: team.id,
      creatorId: owner.id,
      assigneeId: owner.id,
      position: 1024,
    },
  });

  await prisma.task.update({
    where: { id: task.id },
    data: { isBlocked: true, blockedReason: "Waiting for API key", blockedAt: new Date(), blockedById: owner.id },
  });
  await prisma.taskActivity.create({
    data: { taskId: task.id, actorId: owner.id, action: "TASK_BLOCKED", metadata: { reason: "Waiting for API key" } },
  });
  assert.equal((await prisma.task.findUnique({ where: { id: task.id } })).isBlocked, true);

  const subtasks = [];
  for (let index = 0; index < 3; index += 1) {
    subtasks.push(await prisma.taskSubtask.create({
      data: {
        taskId: task.id,
        title: index === 2 ? "<script>alert(1)</script>" : `Subtask ${index + 1}`,
        position: (index + 1) * 1024,
        createdById: owner.id,
      },
    }));
  }
  await prisma.taskSubtask.update({
    where: { id: subtasks[0].id },
    data: { isCompleted: true, completedAt: new Date(), completedById: owner.id },
  });
  const progressMap = await getSubtaskProgressMap(prisma, [task.id]);
  assert.deepEqual(progressMap.get(task.id), { completed: 1, total: 3 });

  await prisma.task.update({
    where: { id: task.id },
    data: {
      status: "DONE",
      isBlocked: false,
      blockedReason: null,
      blockedAt: null,
      blockedById: null,
    },
  });
  await prisma.taskActivity.create({
    data: {
      taskId: task.id,
      actorId: owner.id,
      action: "TASK_UNBLOCKED",
      metadata: { previousReason: "Waiting for API key", clearedBy: "task_completed" },
    },
  });
  const completed = await prisma.task.findUnique({ where: { id: task.id } });
  assert.equal(completed.status, "DONE");
  assert.equal(completed.isBlocked, false);

  await prisma.task.delete({ where: { id: task.id } });
  await prisma.team.delete({ where: { id: team.id } });
  await prisma.user.delete({ where: { id: owner.id } });
  await prisma.$disconnect();
});
