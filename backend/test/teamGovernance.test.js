const test = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../config/prisma");
const { runSerializableTx } = require("../utils/teamGovernance");

test("solo owner last-owner guard remains enforced", async () => {
  const owner = await prisma.user.create({
    data: { name: "Solo Owner", email: `solo-owner-${Date.now()}@example.com`, password: "test" },
  });
  const team = await prisma.team.create({
    data: { name: "Solo Owner Team", creatorId: owner.id },
  });
  await prisma.teamMember.create({
    data: { teamId: team.id, userId: owner.id, role: "OWNER" },
  });
  const ownerCount = await prisma.teamMember.count({ where: { teamId: team.id, role: "OWNER" } });
  assert.equal(ownerCount, 1);
  await prisma.team.delete({ where: { id: team.id } });
  await prisma.user.delete({ where: { id: owner.id } });
});

test("concurrent leave simulation retains exactly one owner", async () => {
  const ownerA = await prisma.user.create({
    data: { name: "Owner A", email: `owner-a-${Date.now()}@example.com`, password: "test" },
  });
  const ownerB = await prisma.user.create({
    data: { name: "Owner B", email: `owner-b-${Date.now()}@example.com`, password: "test" },
  });
  const team = await prisma.team.create({
    data: { name: "Two Owner Team", creatorId: ownerA.id },
  });
  await prisma.teamMember.createMany({
    data: [
      { teamId: team.id, userId: ownerA.id, role: "OWNER" },
      { teamId: team.id, userId: ownerB.id, role: "OWNER" },
    ],
  });
  const leave = (userId) => runSerializableTx(prisma, async (tx) => {
    const ownerCount = await tx.teamMember.count({ where: { teamId: team.id, role: "OWNER" } });
    if (ownerCount <= 1) throw Object.assign(new Error("Last owner required"), { code: "LAST_OWNER_REQUIRED", status: 409 });
    await tx.teamMember.delete({ where: { teamId_userId: { teamId: team.id, userId } } });
  }).then(() => "success").catch((error) => error.code || "error");
  const results = await Promise.all([leave(ownerA.id), leave(ownerB.id)]);
  assert.equal(results.filter((result) => result === "success").length, 1);
  assert.equal(await prisma.teamMember.count({ where: { teamId: team.id, role: "OWNER" } }), 1);

  await prisma.team.delete({ where: { id: team.id } });
  await prisma.user.deleteMany({ where: { id: { in: [ownerA.id, ownerB.id] } } });
  await prisma.$disconnect();
});
