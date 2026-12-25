const crypto = require("crypto");
const prisma = require("../config/prisma");
const { normalizeEmail, sendInviteEmail } = require("../utils/email");
const sse = require("../services/sseService");
const { z, ZodError } = require("zod");
const { recordTeamAudit } = require("../utils/teamGovernance");

const inviteSchema = z.object({
  email: z.string().trim().min(1).max(254).email(),
  role: z.enum(["ADMIN", "MEMBER"]),
});

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const getMembership = (teamId, userId) =>
  prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId } },
  });

const expirePending = (where) =>
  prisma.teamInvitation.updateMany({
    where: { ...where, status: "PENDING", expiresAt: { lte: new Date() } },
    data: { status: "EXPIRED", respondedAt: new Date(), updatedAt: new Date() },
  });

const createInvite = async (req, res) => {
  try {
    const { email, role } = inviteSchema.parse(req.body);
    const inviteeEmail = normalizeEmail(email);
    const { teamId } = req.params;
    const membership = await getMembership(teamId, req.user.id);

    if (!membership) return res.status(403).json({ code: "FORBIDDEN", error: "Only team owner or admin can invite members." });
    if (membership.role === "MEMBER") return res.status(403).json({ code: "FORBIDDEN", error: "Only team owner or admin can invite members." });
    if (membership.role === "ADMIN" && role !== "MEMBER") {
      return res.status(403).json({ code: "ROLE_ESCALATION", error: "Admins can only invite members." });
    }
    if (inviteeEmail === normalizeEmail(req.user.email)) {
      return res.status(400).json({ code: "SELF_INVITE", error: "You cannot invite yourself." });
    }

    const existingUser = await prisma.user.findUnique({ where: { email: inviteeEmail } });
    if (!existingUser) {
      return res.status(404).json({ code: "INVITEE_NOT_REGISTERED", error: "This email is not registered." });
    }
    const activeMember = await prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId, userId: existingUser.id } },
    });
    if (activeMember) return res.status(409).json({ code: "ALREADY_MEMBER", error: "User is already a team member." });

    const now = new Date();
    const days = Math.max(1, Number(process.env.TEAM_INVITE_EXPIRY_DAYS || 7));
    const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    const rawToken = crypto.randomBytes(32).toString("hex");

    let invitation;
    let notification;
    try {
      const result = await prisma.$transaction(async (tx) => {
        await tx.teamInvitation.updateMany({
          where: { teamId, inviteeEmail, status: "PENDING", expiresAt: { lte: now } },
          data: { status: "EXPIRED", respondedAt: now, updatedAt: now },
        });
        const created = await tx.teamInvitation.create({
          data: {
            teamId,
            inviterId: req.user.id,
            inviteeUserId: existingUser?.id || null,
            inviteeEmail,
            role,
            tokenHash: hashToken(rawToken),
            status: "PENDING",
            expiresAt,
            updatedAt: now,
          },
          include: { team: true, inviter: true },
        });
        const [maskedLocal, maskedDomain] = inviteeEmail.split("@");
        const maskedEmail = maskedDomain ? `${maskedLocal.slice(0, 2)}***@${maskedDomain}` : "***";
        await recordTeamAudit(tx, {
          teamId,
          actorId: req.user.id,
          targetUserId: existingUser?.id || null,
          action: "INVITE_SENT",
          metadata: { inviteId: created.id, maskedEmail, role },
          req,
        });
        let createdNotification = null;
        if (existingUser) {
          createdNotification = await tx.notification.create({
            data: {
              userId: existingUser.id,
              type: "TEAM_INVITE",
              title: "Team invitation",
              message: `You were invited to join ${created.team.name}.`,
              invitationId: created.id,
              metadata: { teamId, teamName: created.team.name, inviterName: created.inviter?.name || "A team member", role, invitationId: created.id },
            },
          });
        }
        return { created, createdNotification };
      });
      invitation = result.created;
      notification = result.createdNotification;
    } catch (error) {
      if (error.code === "P2002") {
        return res.status(409).json({ code: "INVITE_ALREADY_PENDING", error: "A pending invite already exists for this email." });
      }
      throw error;
    }

    if (notification) {
      sse.publish(existingUser.id, "notification", {
        id: notification.id,
        type: notification.type,
        title: notification.title,
        message: notification.message,
        invitationId: invitation.id,
      });
    }

    const inviteUrl = `${process.env.FRONTEND_URL || "http://localhost:5173"}/invites/accept?token=${rawToken}`;
    await sendInviteEmail({ email: inviteeEmail, inviteUrl, teamName: invitation.team.name });

    return res.status(201).json({
      id: invitation.id,
      email: inviteeEmail,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
    });
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
    console.error("Create invite error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }
};

const listTeamInvites = async (req, res) => {
  const { teamId } = req.params;
  await expirePending({ teamId });
  const membership = await getMembership(teamId, req.user.id);
  if (!membership || membership.role === "MEMBER") {
    return res.status(403).json({ code: "FORBIDDEN", error: "Only team owner or admin can view invites." });
  }
  const status = String(req.query.status || "PENDING").toUpperCase();
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
  const where = { teamId };
  if (["PENDING", "ACCEPTED", "REJECTED", "REVOKED", "EXPIRED"].includes(status)) where.status = status;
  if (status !== "ALL" && !["PENDING", "ACCEPTED", "REJECTED", "REVOKED", "EXPIRED"].includes(status)) {
    return res.status(400).json({ code: "INVALID_STATUS", error: "Invalid invite status filter." });
  }
  if (typeof req.query.search === "string" && req.query.search.trim()) {
    where.inviteeEmail = { contains: normalizeEmail(req.query.search), mode: "insensitive" };
  }
  const [items, total] = await Promise.all([
    prisma.teamInvitation.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit, include: { inviter: { select: { id: true, name: true } } } }),
    prisma.teamInvitation.count({ where }),
  ]);
  const now = Date.now();
  const safeItems = items.map((item) => ({
    id: item.id,
    inviteeEmail: item.inviteeEmail,
    role: item.role,
    status: item.status,
    inviter: item.inviter,
    createdAt: item.createdAt,
    expiresAt: item.expiresAt,
    respondedAt: item.respondedAt,
    isExpired: item.status === "EXPIRED" || item.expiresAt.getTime() <= now,
    canRevoke: item.status === "PENDING" && item.expiresAt.getTime() > now &&
      (membership.role === "OWNER" || (membership.role === "ADMIN" && item.role === "MEMBER")),
    canResend: item.status === "PENDING" && item.expiresAt.getTime() > now &&
      (membership.role === "OWNER" || (membership.role === "ADMIN" && item.role === "MEMBER")),
  }));
  return res.set("Cache-Control", "no-store").json({ items: safeItems, page, limit, total });
};

const resendInvite = async (req, res) => {
  const { teamId, inviteId } = req.params;
  const now = new Date();
  const membership = await getMembership(teamId, req.user.id);
  if (!membership || membership.role === "MEMBER") {
    return res.status(403).json({ code: "FORBIDDEN", error: "Only team owner or admin can resend invites." });
  }

  const invitation = await prisma.teamInvitation.findUnique({
    where: { id: inviteId },
    include: { team: true },
  });
  if (!invitation || invitation.teamId !== teamId) {
    return res.status(404).json({ code: "NOT_FOUND", error: "Invitation not found." });
  }
  if (membership.role === "ADMIN" && invitation.role !== "MEMBER") {
    return res.status(403).json({ code: "FORBIDDEN", error: "Admins can only resend member invites." });
  }
  if (invitation.status === "PENDING" && invitation.expiresAt <= now) {
    await prisma.teamInvitation.updateMany({
      where: { id: inviteId, status: "PENDING", expiresAt: { lte: now } },
      data: { status: "EXPIRED", respondedAt: now, updatedAt: now },
    });
  }
  if (invitation.status !== "PENDING") {
    return res.status(409).json({ code: `INVITE_${invitation.status}`, error: `Invitation is already ${invitation.status.toLowerCase()}.` });
  }
  if (invitation.updatedAt && invitation.updatedAt.getTime() > now.getTime() - 60_000) {
    const retryAfterSeconds = Math.ceil((invitation.updatedAt.getTime() + 60_000 - now.getTime()) / 1000);
    return res.status(429).json({ code: "RESEND_COOLDOWN", error: "Please wait before resending.", retryAfterSeconds });
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  const expiryDays = Math.max(1, Number(process.env.TEAM_INVITE_EXPIRY_DAYS || 7));
  const expiresAt = new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000);
  let updated;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const rotated = await tx.teamInvitation.updateMany({
        where: { id: inviteId, teamId, status: "PENDING", expiresAt: { gt: now } },
        data: { tokenHash: hashToken(rawToken), expiresAt, updatedAt: now },
      });
      if (rotated.count !== 1) throw Object.assign(new Error("Invite state changed"), { code: "STATE_CHANGED" });
      return tx.teamInvitation.findUnique({
        where: { id: inviteId },
        include: { inviter: { select: { id: true, name: true } } },
      });
    });
  } catch (error) {
    if (error.code === "STATE_CHANGED") {
      return res.status(409).json({ code: "INVITE_STATE_CHANGED", error: "Invitation state changed; please refresh." });
    }
    throw error;
  }

  let emailSent = true;
  try {
    const inviteUrl = `${process.env.FRONTEND_URL || "http://localhost:5173"}/invites/accept?token=${rawToken}`;
    await sendInviteEmail({ email: updated.inviteeEmail, inviteUrl, teamName: invitation.team.name });
  } catch (error) {
    emailSent = false;
    console.error("Invite resend email failed:", error.message);
  }

  return res.status(200).json({
    invite: {
      id: updated.id,
      inviteeEmail: updated.inviteeEmail,
      role: updated.role,
      status: updated.status,
      inviter: updated.inviter,
      createdAt: updated.createdAt,
      expiresAt: updated.expiresAt,
      respondedAt: updated.respondedAt,
    },
    emailSent,
    message: emailSent ? "Invitation email resent." : "Invite updated, but email delivery failed.",
  });
};

const revokeInvite = async (req, res) => {
  const { teamId, inviteId } = req.params;
  const now = new Date();
  await expirePending({ teamId, id: inviteId });
  const membership = await getMembership(teamId, req.user.id);
  if (!membership || membership.role === "MEMBER") return res.status(403).json({ code: "FORBIDDEN", error: "Forbidden." });

  const rowBeforeUpdate = await prisma.teamInvitation.findUnique({
    where: { id: inviteId },
  });
  if (!rowBeforeUpdate || rowBeforeUpdate.teamId !== teamId) {
    return res.status(404).json({ code: "NOT_FOUND", error: "Invitation not found." });
  }
  if (membership.role === "ADMIN" && rowBeforeUpdate.role !== "MEMBER") {
    return res.status(403).json({ code: "FORBIDDEN", error: "Admins cannot revoke admin invites." });
  }

  const conditional = await prisma.teamInvitation.updateMany({
    where: { id: inviteId, teamId, status: "PENDING", expiresAt: { gt: now } },
    data: { status: "REVOKED", respondedAt: now, updatedAt: now },
  });
  if (conditional.count === 0) {
    const row = await prisma.teamInvitation.findUnique({ where: { id: inviteId } });
    if (!row || row.teamId !== teamId) return res.status(404).json({ code: "NOT_FOUND", error: "Invitation not found." });
    if (row.expiresAt <= now && row.status === "PENDING") return res.status(410).json({ code: "INVITE_EXPIRED", error: "Invitation expired." });
    if (row.status === "PENDING") return res.status(409).json({ code: "INVITE_PENDING", error: "Invitation is pending." });
    return res.status(409).json({ code: `INVITE_${row.status}`, error: `Invitation is already ${row.status.toLowerCase()}.` });
  }
  await prisma.teamAuditLog.create({
    data: {
      teamId,
      actorId: req.user.id,
      action: "INVITE_REVOKED",
      metadata: { inviteId, label: "Pending invitation revoked" },
      ipAddress: req.ip?.slice(0,64),
      userAgent: String(req.headers["user-agent"]||"").slice(0,200),
    },
  }).catch(() => null);

  const row = await prisma.teamInvitation.findUnique({ where: { id: inviteId }, include: { team: true, inviteeUser: true } });

  await prisma.notification.create({
    data: {
      userId: req.user.id,
      type: "TEAM_INVITE_REVOKED",
      title: "Invitation revoked",
      message: `An invitation to ${row.team.name} was revoked.`,
      invitationId: row.id,
      metadata: { teamId, teamName: row.team.name, inviterName: req.user.name, role: row.role, invitationId: row.id },
    },
  });
  if (row.inviteeUserId) sse.publish(row.inviteeUserId, "notification", { invitationId: row.id, type: "TEAM_INVITE_REVOKED" });
  return res.json({ id: row.id, status: "REVOKED" });
};

const listMyInvites = async (req, res) => {
  res.set("Cache-Control", "no-store");
  await expirePending({ inviteeUserId: req.user.id });
  await prisma.teamInvitation.updateMany({
    where: { inviteeUserId: null, inviteeEmail: normalizeEmail(req.user.email), status: "PENDING", expiresAt: { gt: new Date() } },
    data: { inviteeUserId: req.user.id, updatedAt: new Date() },
  });
  const items = await prisma.teamInvitation.findMany({
    where: {
      status: "PENDING",
      expiresAt: { gt: new Date() },
      OR: [
        { inviteeUserId: req.user.id },
        { inviteeEmail: normalizeEmail(req.user.email) },
      ],
    },
    include: { team: true, inviter: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
  });
  return res.json({
    items: items.map((item) => ({
      id: item.id,
      email: item.inviteeEmail,
      teamId: item.teamId,
      teamName: item.team.name,
      inviterName: item.inviter?.name || null,
      role: item.role,
      createdAt: item.createdAt,
      expiresAt: item.expiresAt,
    })),
  });
};

const previewByToken = async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.set("Referrer-Policy", "no-referrer");
  const token = String(req.query.token || "");
  if (!token) return res.status(400).json({ code: "VALIDATION_ERROR", error: "Token is required." });
  await prisma.teamInvitation.updateMany({ where: { status: "PENDING", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED", respondedAt: new Date(), updatedAt: new Date() } });
  const row = await prisma.teamInvitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { team: true, inviter: { select: { name: true } } },
  });
  if (!row) return res.status(404).json({ code: "NOT_FOUND", error: "Invitation not found." });
  const [local, domain] = row.inviteeEmail.split("@");
  const maskedEmail = domain ? `${local.slice(0, 2)}***@${domain}` : "***";
  return res.json({
    invitationId: row.id,
    teamName: row.team.name,
    role: row.role,
    inviterName: row.inviter?.name || null,
    maskedEmail,
    status: row.status,
    expiresAt: row.expiresAt,
  });
};

const acceptInvite = async (req, res) => {
  const { inviteId } = req.params;
  const now = new Date();
  return resolveInvite(req, res, inviteId, "ACCEPTED");
};

const rejectInvite = async (req, res) => resolveInvite(req, res, req.params.inviteId, "REJECTED");

const resolveInvite = async (req, res, inviteId, targetStatus) => {
  const now = new Date();
  try {
    const row = await prisma.teamInvitation.findUnique({
      where: { id: inviteId },
      include: { team: true, inviter: true },
    });
    if (!row) return res.status(404).json({ code: "NOT_FOUND", error: "Invitation not found." });
    if (row.status === "PENDING" && row.expiresAt <= now) {
      await prisma.teamInvitation.updateMany({ where: { id: row.id, status: "PENDING", expiresAt: { lte: now } }, data: { status: "EXPIRED", respondedAt: now, updatedAt: now } });
      return res.status(410).json({ code: "INVITE_EXPIRED", error: "Invitation expired." });
    }
    if (row.status !== "PENDING") return res.status(409).json({ code: `INVITE_${row.status}`, error: `Invitation is already ${row.status.toLowerCase()}.` });

    if (normalizeEmail(req.user.email) !== row.inviteeEmail) {
      return res.status(403).json({ code: "EMAIL_MISMATCH", error: "Signed-in email does not match this invitation." });
    }
    let acceptedRow;
    await prisma.$transaction(async (tx) => {
      const recipientWhere = row.inviteeUserId
        ? { inviteeUserId: req.user.id }
        : { inviteeEmail: normalizeEmail(req.user.email) };
      const update = await tx.teamInvitation.updateMany({
        where: { id: inviteId, status: "PENDING", expiresAt: { gt: now }, ...recipientWhere },
        data: targetStatus === "ACCEPTED"
          ? { status: "ACCEPTED", inviteeUserId: req.user.id, respondedAt: now, updatedAt: now }
          : { status: "REJECTED", respondedAt: now, updatedAt: now },
      });
      if (update.count !== 1) throw Object.assign(new Error("Invite state changed"), { code: "STATE_CHANGED" });

      await recordTeamAudit(tx, {
        teamId: row.teamId,
        actorId: req.user.id,
        targetUserId: req.user.id,
        action: targetStatus === "ACCEPTED" ? "INVITE_ACCEPTED" : "INVITE_REJECTED",
        metadata: { inviteId, role: row.role },
        req,
      });

      acceptedRow = await tx.teamInvitation.findUnique({ where: { id: inviteId }, include: { team: true } });
      if (targetStatus === "ACCEPTED") {
        try {
          await tx.teamMember.create({
            data: { teamId: row.teamId, userId: req.user.id, role: row.role, joinedAt: now },
          });
        } catch (error) {
          if (error.code !== "P2002") throw error;
        }
        await tx.notification.updateMany({
          where: { invitationId: inviteId, userId: req.user.id, type: "TEAM_INVITE", isRead: false },
          data: { isRead: true, readAt: now },
        });
        if (row.inviterId) {
          await tx.notification.create({
            data: {
              userId: row.inviterId,
              type: "TEAM_INVITE_ACCEPTED",
              title: "Invitation accepted",
              message: `${req.user.name} accepted your invitation to ${row.team.name}.`,
              invitationId: inviteId,
              metadata: { teamId: row.teamId, teamName: row.team.name, inviterName: req.user.name, role: row.role, invitationId: inviteId },
            },
          });
        }
      } else if (row.inviterId) {
        await tx.notification.create({
          data: {
            userId: row.inviterId,
            type: "TEAM_INVITE_REJECTED",
            title: "Invitation rejected",
            message: `${req.user.name} rejected your invitation to ${row.team.name}.`,
            invitationId: inviteId,
            metadata: { teamId: row.teamId, teamName: row.team.name, inviterName: req.user.name, role: row.role, invitationId: inviteId },
          },
        });
      }
    });

    if (targetStatus === "ACCEPTED" && row.inviterId) {
      sse.publish(row.inviterId, "notification", { type: "TEAM_INVITE_ACCEPTED", invitationId: inviteId });
    } else if (row.inviterId) {
      sse.publish(row.inviterId, "notification", { type: "TEAM_INVITE_REJECTED", invitationId: inviteId });
    }

    return res.status(200).json({
      invitation: acceptedRow,
      membership: targetStatus === "ACCEPTED" ? { teamId: row.teamId, userId: req.user.id, role: row.role } : null,
    });
  } catch (error) {
    if (error.code === "STATE_CHANGED") return res.status(409).json({ code: "INVITE_STATE_CHANGED", error: "Invitation state changed; please refresh." });
    console.error("Resolve invite error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }
};

const listNotifications = async (req, res) => {
  await expirePending({ inviteeUserId: req.user.id });
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const where = { userId: req.user.id };
  const [items, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      include: { invitation: { select: { status: true, expiresAt: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.notification.count({ where: { userId: req.user.id, isRead: false } }),
  ]);
  const enriched = items.map((item) => ({
    ...item,
    invitationStatus: item.invitation?.status || null,
    expiresAt: item.invitation?.expiresAt || null,
  }));
  return res.json({ items: enriched, unreadCount, page, limit });
};

const markNotificationRead = async (req, res) => {
  const result = await prisma.notification.updateMany({
    where: { id: req.params.id, userId: req.user.id },
    data: { isRead: true, readAt: new Date() },
  });
  if (result.count === 0) return res.status(404).json({ code: "NOT_FOUND", error: "Notification not found." });
  return res.json({ id: req.params.id, isRead: true });
};

const markAllNotificationsRead = async (req, res) => {
  await prisma.notification.updateMany({
    where: { userId: req.user.id, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return res.json({ success: true });
};

module.exports = {
  createInvite,
  listTeamInvites,
  revokeInvite,
  listMyInvites,
  previewByToken,
  acceptInvite,
  rejectInvite,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  resendInvite,
};
