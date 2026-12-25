const pool = require("../config/db");
const { teamSchema } = require("../validations/teamValidation");
const { ZodError } = require("zod");
const bcrypt = require("bcrypt");
const prisma = require("../config/prisma");
const sse = require("../services/sseService");
const { runSerializableTx, recordTeamAudit } = require("../utils/teamGovernance");

const createTeam = async (req, res) => {
  try {
    const { name } = teamSchema.parse(req.body);
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const newTeam = await client.query(
        "INSERT INTO teams (name, creator_id) VALUES ($1, $2) RETURNING *",
        [name, req.user.id],
      );

      await client.query(
        "INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, 'OWNER')",
        [newTeam.rows[0].id, req.user.id],
      );

      await client.query("COMMIT");
      res.status(201).json(newTeam.rows[0]);
    } catch (dbError) {
      await client.query("ROLLBACK");
      throw dbError;
    } finally {
      client.release();
    }
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ error: error.issues[0].message });
    }
    console.error("Create Team Error:", error);
    res.status(500).json({ error: "Server error while creating team" });
  }
};

const getTeams = async (req, res) => {
  try {
    const teams = await pool.query(
      `SELECT t.*, tm.role FROM teams t 
       JOIN team_members tm ON t.id = tm.team_id 
       WHERE tm.user_id = $1`,
      [req.user.id],
    );
    res.status(200).json(teams.rows);
  } catch (error) {
    res.status(500).json({ error: "Server error" });
  }
};

const deleteTeam = async (req, res) => {
  try {
    const { id } = req.params;

    const deletedTeam = await pool.query(
      "DELETE FROM teams WHERE id = $1 AND creator_id = $2 RETURNING *",
      [id, req.user.id],
    );

    if (deletedTeam.rows.length === 0) {
      return res
        .status(404)
        .json({ error: "Team not found or you are not the creator" });
    }

    res.status(200).json({ message: "Team deleted successfully" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Server error" });
  }
};

const addTeamMember = async (req, res) => {
  try {
    const { teamId } = req.params;
    const { email } = req.body;

    const team = await pool.query("SELECT * FROM teams WHERE id = $1 AND creator_id = $2", [teamId, req.user.id]);
    if (team.rows.length === 0) {
      return res.status(403).json({ error: "Only the team creator can add members." });
    }

    const user = await pool.query("SELECT id, name FROM users WHERE email = $1", [email]);
    if (user.rows.length === 0) {
      return res.status(404).json({ error: "User with this email does not exist." });
    }

    const isMember = await pool.query("SELECT * FROM team_members WHERE team_id = $1 AND user_id = $2", [teamId, user.rows[0].id]);
    if (isMember.rows.length > 0) {
      return res.status(400).json({ error: "User is already a member of this team." });
    }
    await pool.query("INSERT INTO team_members (team_id, user_id) VALUES ($1, $2)", [teamId, user.rows[0].id]);
    res.status(201).json({ message: "Member added successfully", member: user.rows[0] });
  } catch (error) {
    console.error("Add Member Error:", error);
    res.status(500).json({ error: "Server error" });
  }
};

const getTeamMembers = async (req, res) => {
  try {
    const { teamId } = req.params;
    const members = await pool.query(
      `SELECT u.id, u.name, u.email, tm.role
       FROM users u 
       JOIN team_members tm ON u.id = tm.user_id 
       WHERE tm.team_id = $1`,
      [teamId]
    );
    res.status(200).json(members.rows);
  } catch (error) {
    res.status(500).json({ error: "Server error" });
  }
};

const removeTeamMember = async (req, res) => {
  try {
    const { teamId, userId } = req.params;

    const team = await pool.query("SELECT creator_id FROM teams WHERE id = $1", [teamId]);
    
    if (team.rows.length === 0) {
      return res.status(404).json({ error: "Team not found" });
    }

    if (team.rows[0].creator_id !== req.user.id) {
      return res.status(403).json({ error: "Only the team creator can remove members." });
    }
    if (userId === req.user.id) {
      return res.status(400).json({ error: "You cannot remove yourself from the team." });
    }
    const deleted = await pool.query(
      "DELETE FROM team_members WHERE team_id = $1 AND user_id = $2 RETURNING *",
      [teamId, userId]
    );

    if (deleted.rows.length === 0) {
      return res.status(404).json({ error: "Member not found in this team" });
    }

    res.status(200).json({ message: "Member removed successfully" });
  } catch (error) {
    console.error("Remove Member Error:", error);
    res.status(500).json({ error: "Server error" });
  }
};


const getMembersForTeam = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  const teamId = req.params.teamId;
  const caller = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId: req.user.id } },
  });
  if (!caller) return res.status(403).json({ code: "FORBIDDEN", error: "Not a team member." });
  const members = await prisma.teamMember.findMany({
    where: { teamId },
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });
  const openCounts = await prisma.task.groupBy({
    by: ["assigneeId"],
    where: { teamId, status: { not: "DONE" }, assigneeId: { not: null } },
    _count: { _all: true },
  });
  const countMap = new Map(openCounts.map((row) => [row.assigneeId, row._count._all]));
  const roleRank = { OWNER: 0, ADMIN: 1, MEMBER: 2 };
  const items = members
    .sort((a, b) => roleRank[a.role] - roleRank[b.role] || a.joinedAt - b.joinedAt)
    .map((member) => ({
      id: member.userId,
      name: member.user.name,
      ...(["OWNER", "ADMIN"].includes(caller.role) ? { email: member.user.email } : {}),
      role: member.role,
      joinedAt: member.joinedAt,
      openTaskCount: countMap.get(member.userId) || 0,
      isSelf: member.userId === req.user.id,
      canChangeRole: caller.role === "OWNER" && member.role !== "OWNER",
      canRemove: caller.role === "OWNER"
        ? member.role !== "OWNER" || true
        : caller.role === "ADMIN" && member.role === "MEMBER",
    }));
  return res.json({ items });
};

const changeMemberRole = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  const { teamId, memberUserId } = req.params;
  const role = req.body?.role;
  if (!["ADMIN", "MEMBER"].includes(role)) {
    return res.status(role === "OWNER" ? 400 : 400).json({
      code: role === "OWNER" ? "USE_TRANSFER_OWNERSHIP" : "VALIDATION_ERROR",
      error: role === "OWNER" ? "Use ownership transfer." : "Role must be ADMIN or MEMBER.",
    });
  }
  let notification;
  try {
    await runSerializableTx(prisma, async (tx) => {
      const caller = await tx.teamMember.findUnique({
        where: { teamId_userId: { teamId, userId: req.user.id } },
      });
      if (!caller || caller.role !== "OWNER") {
        throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN", status: 403 });
      }
      const target = await tx.teamMember.findUnique({
        where: { teamId_userId: { teamId, userId: memberUserId } },
        include: { user: { select: { id: true, name: true } } },
      });
      if (!target) throw Object.assign(new Error("Member not found"), { code: "NOT_FOUND", status: 404 });
      if (target.role === "OWNER") {
        const ownerCount = await tx.teamMember.count({ where: { teamId, role: "OWNER" } });
        if (ownerCount <= 1) throw Object.assign(new Error("Last owner required"), { code: "LAST_OWNER_REQUIRED", status: 409 });
      }
      if (target.role === role) return;
      await tx.teamMember.update({
        where: { teamId_userId: { teamId, userId: memberUserId } },
        data: { role },
      });
      await recordTeamAudit(tx, {
        teamId,
        actorId: req.user.id,
        targetUserId: memberUserId,
        action: "ROLE_CHANGED",
        metadata: { fromRole: target.role, toRole: role, targetName: target.user?.name || "Deleted User" },
        req,
      });
      if (memberUserId !== req.user.id) {
        notification = await tx.notification.create({
          data: {
            userId: memberUserId,
            type: "TEAM_ROLE_CHANGED",
            title: "Team role changed",
            message: `Your role changed from ${target.role} to ${role}.`,
            metadata: { teamId, fromRole: target.role, toRole: role },
          },
        });
      }
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    console.error("Change member role error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }
  if (notification) sse.publish(notification.userId, "notification", { id: notification.id, type: notification.type, title: notification.title, message: notification.message });
  return res.json({ ok: true });
};

const removeOrLeaveMember = async ({ req, res, isSelf = false, action = "MEMBER_REMOVED" }) => {
  res.set("Cache-Control", "no-store, private");
  const teamId = req.params.teamId;
  const memberUserId = isSelf ? req.user.id : req.params.memberUserId;
  const unassignOpenTasks = typeof req.query.unassignOpenTasks === "string"
    ? req.query.unassignOpenTasks !== "false"
    : req.body?.unassignOpenTasks !== false;
  let notifications = [];
  try {
    await runSerializableTx(prisma, async (tx) => {
      const caller = await tx.teamMember.findUnique({
        where: { teamId_userId: { teamId, userId: req.user.id } },
      });
      if (!caller) throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN", status: 403 });
      const target = await tx.teamMember.findUnique({
        where: { teamId_userId: { teamId, userId: memberUserId } },
        include: { user: { select: { id: true, name: true } } },
      });
      if (!target) throw Object.assign(new Error("Member not found"), { code: "NOT_FOUND", status: 404 });
      if (!isSelf) {
        if (caller.role === "MEMBER") throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN", status: 403 });
        if (caller.role === "ADMIN" && target.role !== "MEMBER") throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN", status: 403 });
        if (caller.role === "OWNER" && false) {}
      }
      if (target.role === "OWNER") {
        const ownerCount = await tx.teamMember.count({ where: { teamId, role: "OWNER" } });
        if (ownerCount <= 1) throw Object.assign(new Error("Last owner required"), { code: "LAST_OWNER_REQUIRED", status: 409 });
      }
      let unassignedTasksCount = 0;
      if (unassignOpenTasks) {
        const openTasks = await tx.task.findMany({
          where: { teamId, assigneeId: memberUserId, status: { not: "DONE" } },
          select: { id: true, title: true },
        });
        unassignedTasksCount = openTasks.length;
        await tx.task.updateMany({
          where: { id: { in: openTasks.map((task) => task.id) } },
          data: { assigneeId: null },
        });
        for (const task of openTasks) {
          await tx.taskActivity.create({
            data: {
              taskId: task.id,
              actorId: req.user.id,
              action: "ASSIGNEE_CHANGED",
              metadata: { fromUserId: memberUserId, fromName: target.user?.name || "Deleted User", toUserId: null, toName: null },
            },
          });
        }
      }
      await tx.teamMember.delete({
        where: { teamId_userId: { teamId, userId: memberUserId } },
      });
      await recordTeamAudit(tx, {
        teamId,
        actorId: req.user.id,
        targetUserId: memberUserId,
        action,
        metadata: { targetName: target.user?.name || "Deleted User", removedRole: target.role, unassignedTasksCount },
        req,
      });
      if (memberUserId !== req.user.id) {
        const team = await tx.team.findUnique({ where: { id: teamId }, select: { name: true } });
        notifications.push(await tx.notification.create({
          data: {
            userId: memberUserId,
            type: "TEAM_REMOVED",
            title: "Team membership changed",
            message: isSelf ? `A member left ${team.name}.` : `You were removed from ${team.name}.`,
            metadata: { teamId, teamName: team.name },
          },
        }));
      }
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    console.error("Remove or leave member error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }
  for (const notification of notifications) {
    sse.publish(notification.userId, "notification", { id: notification.id, type: notification.type, title: notification.title, message: notification.message });
  }
  return res.json({ ok: true });
};

const removeMember = (req, res) => removeOrLeaveMember({ req, res });
const leaveTeam = (req, res) => removeOrLeaveMember({ req, res, isSelf: true, action: "MEMBER_LEFT" });

const transferOwnership = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  const teamId = req.params.teamId;
  const { targetUserId, confirmTeamName, currentPassword } = req.body || {};
  if (!targetUserId || targetUserId === req.user.id) {
    return res.status(400).json({ code: targetUserId ? "CANNOT_TRANSFER_TO_SELF" : "VALIDATION_ERROR", error: "Invalid target." });
  }
  let notification;
  try {
    await runSerializableTx(prisma, async (tx) => {
      const team = await tx.team.findUnique({ where: { id: teamId } });
      if (!team) throw Object.assign(new Error("Team not found"), { code: "NOT_FOUND", status: 404 });
      if (String(confirmTeamName || "").trim() !== team.name.trim()) {
        throw Object.assign(new Error("Team name confirmation mismatch"), { code: "CONFIRMATION_MISMATCH", status: 400 });
      }
      const caller = await tx.teamMember.findUnique({
        where: { teamId_userId: { teamId, userId: req.user.id } },
      });
      if (!caller || caller.role !== "OWNER") throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN", status: 403 });
      const passwordOwner = await tx.user.findUnique({ where: { id: req.user.id }, select: { password: true } });
      if (passwordOwner?.password) {
        if (!currentPassword) throw Object.assign(new Error("Current password required"), { code: "INVALID_PASSWORD", status: 401 });
        if (!(await bcrypt.compare(String(currentPassword), passwordOwner.password))) {
          throw Object.assign(new Error("Invalid password"), { code: "INVALID_PASSWORD", status: 403 });
        }
      }
      const target = await tx.teamMember.findUnique({
        where: { teamId_userId: { teamId, userId: targetUserId } },
        include: { user: { select: { id: true, name: true } } },
      });
      if (!target) throw Object.assign(new Error("Target is not a team member"), { code: "TARGET_NOT_TEAM_MEMBER", status: 404 });
      await tx.teamMember.update({
        where: { teamId_userId: { teamId, userId: targetUserId } },
        data: { role: "OWNER" },
      });
      await tx.teamMember.update({
        where: { teamId_userId: { teamId, userId: req.user.id } },
        data: { role: "ADMIN" },
      });
      await recordTeamAudit(tx, {
        teamId,
        actorId: req.user.id,
        targetUserId,
        action: "OWNERSHIP_TRANSFERRED",
        metadata: { fromUserId: req.user.id, fromName: req.user.name, toUserId: targetUserId, toName: target.user?.name || "Deleted User", previousTargetRole: target.role },
        req,
      });
      notification = await tx.notification.create({
        data: {
          userId: targetUserId,
          type: "TEAM_OWNERSHIP_TRANSFERRED",
          title: "Team ownership transferred",
          message: `${req.user.name} transferred ownership of ${team.name} to you.`,
          metadata: { teamId, teamName: team.name },
        },
      });
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    console.error("Transfer ownership error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }
  if (notification) sse.publish(notification.userId, "notification", { id: notification.id, type: notification.type, title: notification.title, message: notification.message });
  return res.json({ ok: true });
};

const getAuditLogs = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  const teamId = req.params.teamId;
  const caller = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId: req.user.id } },
  });
  if (!caller) return res.status(403).json({ code: "FORBIDDEN", error: "Forbidden." });
  if (!["OWNER", "ADMIN"].includes(caller.role)) return res.status(403).json({ code: "FORBIDDEN", error: "Forbidden." });
  const limit = Math.min(50, Math.max(1, Number(req.query.limit || 30)));
  let cursor = null;
  if (req.query.cursor) {
    try {
      cursor = JSON.parse(Buffer.from(String(req.query.cursor), "base64").toString("utf8"));
      if (!cursor.createdAt || !cursor.id) cursor = null;
    } catch {
      cursor = null;
    }
    if (!cursor) return res.status(400).json({ code: "INVALID_CURSOR", error: "Invalid cursor." });
  }
  const where = { teamId };
  if (req.query.action) {
    const actions = String(req.query.action).split(",").map((value) => value.trim()).filter(Boolean);
    where.action = actions.length === 1 ? actions[0] : { in: actions };
  }
  if (req.query.actorId) where.actorId = req.query.actorId;
  if (cursor) {
    const createdAt = new Date(cursor.createdAt);
    if (Number.isNaN(createdAt.getTime())) return res.status(400).json({ code: "INVALID_CURSOR", error: "Invalid cursor." });
    where.OR = [
      { createdAt: { lt: createdAt } },
      { createdAt, id: { lt: cursor.id } },
    ];
  }
  const rows = await prisma.teamAuditLog.findMany({
    where,
    include: {
      actor: { select: { id: true, name: true } },
      targetUser: { select: { id: true, name: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });
  const hasMore = rows.length > limit;
  const sliced = rows.slice(0, limit);
  const items = sliced.map((row) => ({
    id: row.id,
    action: row.action,
    metadata: row.metadata,
    createdAt: row.createdAt,
    actor: row.actor ? { id: row.actor.id, name: row.actor.name, isDeleted: false } : { id: null, name: "Deleted User", isDeleted: true },
    targetUser: row.targetUser ? { id: row.targetUser.id, name: row.targetUser.name, isDeleted: false } : { id: null, name: "Deleted User", isDeleted: true },
  }));
  const last = sliced[sliced.length - 1];
  const nextCursor = hasMore && last
    ? Buffer.from(JSON.stringify({ createdAt: last.createdAt.toISOString(), id: last.id }), "utf8").toString("base64")
    : null;
  return res.json({ items, hasMore, nextCursor });
};

module.exports = {
  createTeam,
  getTeams,
  deleteTeam,
  addTeamMember,
  getTeamMembers,
  getMembersForTeam,
  changeMemberRole,
  removeMember,
  leaveTeam,
  transferOwnership,
  getAuditLogs,
  removeTeamMember,
};
