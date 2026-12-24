const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const prisma = require("../config/prisma");

const testPrefix = `invite-test-${Date.now()}`;

test.after(async () => {
  await prisma.emailVerificationToken.deleteMany({
    where: { email: { contains: "invite-test-" } },
  });
  await prisma.notification.deleteMany({
    where: { user: { email: { contains: "invite-test-" } } },
  });
  await prisma.teamInvitation.deleteMany({
    where: { inviteeEmail: { contains: "invite-test-" } },
  });
  await prisma.team.deleteMany({
    where: { name: { startsWith: "Invite Test" } },
  });
  await prisma.user.deleteMany({
    where: { email: { contains: "invite-test-" } },
  });
  await prisma.$disconnect();
});

test("partial unique index rejects one active duplicate invite", async () => {
  const creator = await prisma.user.create({
    data: { name: "Test Creator", email: `${testPrefix}-creator@example.com`, password: "test" },
  });
  const team = await prisma.team.create({
    data: { name: "Invite Test Team", creatorId: creator.id },
  });
  await prisma.teamMember.create({
    data: { teamId: team.id, userId: creator.id, role: "OWNER" },
  });

  const email = `${testPrefix}-duplicate@example.com`;
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await prisma.teamInvitation.create({
    data: {
      teamId: team.id,
      inviterId: creator.id,
      inviteeEmail: email,
      role: "MEMBER",
      tokenHash: crypto.randomBytes(32).toString("hex"),
      expiresAt,
    },
  });

  await assert.rejects(
    () => prisma.teamInvitation.create({
      data: {
        teamId: team.id,
        inviterId: creator.id,
        inviteeEmail: email,
        role: "MEMBER",
        tokenHash: crypto.randomBytes(32).toString("hex"),
        expiresAt,
      },
    }),
    (error) => error.code === "P2002",
  );
});

test("expired invite can be re-invited and first race winner wins", async () => {
  const creator = await prisma.user.create({
    data: { name: "Test Creator Two", email: `${testPrefix}-creator2@example.com`, password: "test" },
  });
  const invitee = await prisma.user.create({
    data: { name: "Test Invitee", email: `${testPrefix}-invitee@example.com`, password: "test", emailVerified: true },
  });
  const team = await prisma.team.create({
    data: { name: "Invite Test Race", creatorId: creator.id },
  });
  await prisma.teamMember.create({
    data: { teamId: team.id, userId: creator.id, role: "OWNER" },
  });

  const expired = await prisma.teamInvitation.create({
    data: {
      teamId: team.id,
      inviterId: creator.id,
      inviteeUserId: invitee.id,
      inviteeEmail: invitee.email,
      role: "MEMBER",
      tokenHash: crypto.randomBytes(32).toString("hex"),
      expiresAt: new Date(Date.now() - 1000),
    },
  });
  await prisma.teamInvitation.update({
    where: { id: expired.id },
    data: { status: "EXPIRED" },
  });

  const fresh = await prisma.teamInvitation.create({
    data: {
      teamId: team.id,
      inviterId: creator.id,
      inviteeUserId: invitee.id,
      inviteeEmail: invitee.email,
      role: "MEMBER",
      tokenHash: crypto.randomBytes(32).toString("hex"),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  const now = new Date();
  const results = await Promise.all([
    prisma.teamInvitation.updateMany({
      where: { id: fresh.id, status: "PENDING", expiresAt: { gt: now } },
      data: { status: "ACCEPTED", respondedAt: now },
    }),
    prisma.teamInvitation.updateMany({
      where: { id: fresh.id, status: "PENDING", expiresAt: { gt: now } },
      data: { status: "ACCEPTED", respondedAt: now },
    }),
  ]);
  assert.equal(results.reduce((sum, result) => sum + result.count, 0), 1);
});

test("email verification claims pending invite atomically without duplicate notifications", async () => {
  const creator = await prisma.user.create({
    data: { name: "Verify Creator", email: `${testPrefix}-verify-creator@example.com`, password: "test" },
  });
  const invitee = await prisma.user.create({
    data: {
      name: "Verify Invitee",
      email: `${testPrefix}-verify-invitee@example.com`,
      password: "test",
      emailVerified: false,
      emailVerifiedAt: null,
    },
  });
  const team = await prisma.team.create({
    data: { name: "Invite Test Verification", creatorId: creator.id },
  });
  await prisma.teamMember.create({
    data: { teamId: team.id, userId: creator.id, role: "OWNER" },
  });
  const invitation = await prisma.teamInvitation.create({
    data: {
      teamId: team.id,
      inviterId: creator.id,
      inviteeEmail: invitee.email,
      role: "MEMBER",
      tokenHash: crypto.randomBytes(32).toString("hex"),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  const rawToken = crypto.randomBytes(32).toString("hex");
  const verification = await prisma.emailVerificationToken.create({
    data: {
      userId: invitee.id,
      email: invitee.email,
      tokenHash: crypto.createHash("sha256").update(rawToken).digest("hex"),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });

  const now = new Date();
  const results = await Promise.all([
    prisma.emailVerificationToken.updateMany({
      where: { id: verification.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    }),
    prisma.emailVerificationToken.updateMany({
      where: { id: verification.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    }),
  ]);
  assert.equal(results.reduce((sum, result) => sum + result.count, 0), 1);

  await prisma.user.update({
    where: { id: invitee.id },
    data: { emailVerified: true, emailVerifiedAt: now },
  });
  await prisma.teamInvitation.update({
    where: { id: invitation.id },
    data: { inviteeUserId: invitee.id, updatedAt: now },
  });
  const existing = await prisma.notification.findFirst({
    where: { userId: invitee.id, invitationId: invitation.id, type: "TEAM_INVITE" },
  });
  if (!existing) {
    await prisma.notification.create({
      data: {
        userId: invitee.id,
        type: "TEAM_INVITE",
        title: "Team invitation",
        message: "You were invited to join a team.",
        invitationId: invitation.id,
        metadata: { invitationId: invitation.id, teamId: team.id },
      },
    });
  }
  const notificationCount = await prisma.notification.count({
    where: { userId: invitee.id, invitationId: invitation.id, type: "TEAM_INVITE" },
  });
  assert.equal(notificationCount, 1);
  assert.equal(await prisma.emailVerificationToken.count({ where: { tokenHash: verification.tokenHash } }), 1);
});
