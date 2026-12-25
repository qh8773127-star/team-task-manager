const test = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../config/prisma");
const { normalizeAndValidateTaskLinkUrl, detectLinkProvider } = require("../utils/taskLinkUtils");
const { getTaskLinkCountMap } = require("../utils/taskLinkProgress");

test("task link URL validation rejects unsafe protocols and credentials", () => {
  for (const unsafe of [
    "javascript:alert(1)",
    "data:text/html,<script>",
    "vbscript:msgbox(1)",
    "ftp://example.com",
    "https://user:pass@example.com",
  ]) {
    assert.throws(() => normalizeAndValidateTaskLinkUrl(unsafe));
  }
  assert.equal(detectLinkProvider("https://evilgithub.com/test"), "link");
  assert.equal(detectLinkProvider("https://github.com/org/repo/pull/12"), "github");
  assert.equal(detectLinkProvider("https://www.figma.com/file/abc"), "figma");
  assert.equal(detectLinkProvider("https://drive.google.com/file/d/123"), "drive");
});

test("task links, completion timestamps, and batched counts stay consistent", async () => {
  const owner = await prisma.user.create({
    data: { name: "Link Owner", email: `link-owner-${Date.now()}@example.com`, password: "test" },
  });
  const team = await prisma.team.create({
    data: { name: "Link Test Team", creatorId: owner.id },
  });
  await prisma.teamMember.create({
    data: { teamId: team.id, userId: owner.id, role: "OWNER" },
  });
  const task = await prisma.task.create({
    data: {
      title: "Link test",
      teamId: team.id,
      creatorId: owner.id,
      assigneeId: owner.id,
      status: "DONE",
      completedAt: new Date(),
      position: 1024,
    },
  });
  const link = await prisma.taskLink.create({
    data: {
      taskId: task.id,
      label: "Auth PR",
      url: "https://github.com/org/repo/pull/12",
      provider: "github",
      createdById: owner.id,
    },
  });
  const linkMap = await getTaskLinkCountMap(prisma, [task.id]);
  assert.equal(linkMap.get(task.id), 1);
  assert.equal(await prisma.taskLink.count({ where: { taskId: task.id } }), 1);

  await prisma.task.update({
    where: { id: task.id },
    data: { status: "IN_PROGRESS", completedAt: null },
  });
  assert.equal((await prisma.task.findUnique({ where: { id: task.id } })).completedAt, null);

  await prisma.taskLink.delete({ where: { id: link.id } });
  await prisma.task.delete({ where: { id: task.id } });
  await prisma.team.delete({ where: { id: team.id } });
  await prisma.user.delete({ where: { id: owner.id } });
  await prisma.$disconnect();
});
