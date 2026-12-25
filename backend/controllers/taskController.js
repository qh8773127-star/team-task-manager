const prisma = require("../config/prisma");
const { taskSchema, taskUpdateSchema } = require("../validations/taskValidation");
const { ZodError, z } = require("zod");
const crypto = require("crypto");
const sse = require("../services/sseService");

const normalizeDate = (value) => {
  if (!value) return null;
  if (typeof value === "string") return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  return value.toISOString().slice(0, 10);
};

const assertTaskAccess = async (taskId, userId) => {
  if (!z.string().uuid().safeParse(taskId).success) return null;
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: {
      team: true,
      creator: { select: { id: true, name: true } },
      assignee: { select: { id: true, name: true } },
    },
  });
  if (!task) return null;
  const membership = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId: task.teamId, userId } },
  });
  return membership ? { task, membership } : null;
};

const createTask = async (req, res) => {
  try {
    const data = taskSchema.parse(req.body);
    const membership = await prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId: data.team_id, userId: req.user.id } },
    });
    if (!membership) return res.status(403).json({ code: "FORBIDDEN", error: "You are not a member of this team." });
    if (data.assignee_id) {
      const assigneeMembership = await prisma.teamMember.findUnique({
        where: { teamId_userId: { teamId: data.team_id, userId: data.assignee_id } },
      });
      if (!assigneeMembership) return res.status(400).json({ code: "ASSIGNEE_NOT_MEMBER", error: "Assignee must be an active team member." });
    }

    const assignee = data.assignee_id
      ? await prisma.user.findUnique({ where: { id: data.assignee_id }, select: { id: true, name: true } })
      : null;
    const created = await prisma.$transaction(async (tx) => {
      const bottom = await tx.task.aggregate({
        where: { teamId: data.team_id, status: data.status || "TODO" },
        _max: { position: true },
      });
      const task = await tx.task.create({
        data: {
          title: data.title,
          description: data.description?.trim() || null,
          teamId: data.team_id,
          assigneeId: data.assignee_id || null,
          creatorId: req.user.id,
          status: data.status || "TODO",
          priority: data.priority || "MEDIUM",
          dueDate: data.due_date ? new Date(`${data.due_date}T00:00:00.000Z`) : null,
          position: (bottom._max.position ?? 0) + 1024,
        },
      });
      await tx.taskActivity.create({
        data: {
          taskId: task.id,
          actorId: req.user.id,
          action: "TASK_CREATED",
          metadata: { title: task.title, status: task.status, assigneeName: assignee?.name || null },
        },
      });
      if (assignee && assignee.id !== req.user.id) {
        await tx.notification.create({
          data: {
            userId: assignee.id,
            type: "TASK_ASSIGNED",
            title: "Task assigned",
            message: `${req.user.name} assigned you to ${task.title}.`,
            taskId: task.id,
            metadata: { teamId: task.teamId, taskId: task.id, taskTitle: task.title, authorName: req.user.name },
          },
        });
      }
      return task;
    });
    return res.status(201).json(created);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
    if (error.code === "P2002") return res.status(409).json({ code: "CONFLICT", error: "A unique constraint was violated." });
    console.error("Create task error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }
};

const getTasks = async (req, res) => {
  const teamId = typeof req.query.team_id === "string" ? req.query.team_id : null;
  if (teamId) {
    const membership = await prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId, userId: req.user.id } },
    });
    if (!membership) return res.status(403).json({ code: "FORBIDDEN", error: "You are not a member of this team." });
  }
  const tasks = await prisma.task.findMany({
    where: teamId
      ? { teamId }
      : { team: { members: { some: { userId: req.user.id } } } },
    orderBy: { createdAt: "desc" },
  });
  return res.json(tasks);
};

const getTask = async (req, res) => {
  const access = await assertTaskAccess(req.params.id, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  const fullTask = await prisma.task.findUnique({
    where: { id: access.task.id },
    include: {
      blockedBy: { select: { id: true, name: true } },
      subtasks: {
        include: {
          completedBy: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
        },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      },
    },
  });
  const completed = fullTask.subtasks.filter((item) => item.isCompleted).length;
  return res.json({
    ...fullTask,
    subtaskProgress: { completed, total: fullTask.subtasks.length },
  });
};

const updateTask = async (req, res) => {
  try {
    req.body = taskUpdateSchema.parse(req.body);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  const access = await assertTaskAccess(req.params.id, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  const { task } = access;
  const body = req.body || {};
  const next = {};
  if (Object.prototype.hasOwnProperty.call(body, "title")) next.title = typeof body.title === "string" ? body.title.trim() : body.title;
  if (Object.prototype.hasOwnProperty.call(body, "description")) next.description = typeof body.description === "string" ? body.description.trim() : body.description;
  if (Object.prototype.hasOwnProperty.call(body, "status")) next.status = body.status;
  if (Object.prototype.hasOwnProperty.call(body, "priority")) next.priority = body.priority;
  if (Object.prototype.hasOwnProperty.call(body, "assignee_id")) next.assigneeId = body.assignee_id || null;
  if (Object.prototype.hasOwnProperty.call(body, "due_date")) next.dueDate = body.due_date ? new Date(`${body.due_date}T00:00:00.000Z`) : null;

  try {
    let assignmentNotification = null;
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.task.findUnique({
        where: { id: task.id },
        include: { assignee: { select: { id: true, name: true } }, creator: { select: { id: true, name: true } } },
      });
      const activities = [];
      if (next.status !== undefined && next.status !== current.status) {
        activities.push({ action: "STATUS_CHANGED", metadata: { from: current.status, to: next.status } });
      }
      if (next.status === "DONE" && current.status !== "DONE") {
        next.completedAt = new Date();
      }
      if (next.status && next.status !== "DONE" && current.status === "DONE") {
        next.completedAt = null;
      }
      if (next.status === "DONE" && current.isBlocked) {
        activities.push({
          action: "TASK_UNBLOCKED",
          metadata: { previousReason: current.blockedReason, clearedBy: "task_completed" },
        });
      }
      if (next.priority !== undefined && next.priority !== current.priority) {
        activities.push({ action: "PRIORITY_CHANGED", metadata: { from: current.priority, to: next.priority } });
      }
      if (next.assigneeId !== undefined && next.assigneeId !== current.assigneeId) {
        if (next.assigneeId) {
          const member = await tx.teamMember.findUnique({ where: { teamId_userId: { teamId: current.teamId, userId: next.assigneeId } } });
          if (!member) throw Object.assign(new Error("Assignee must be an active team member"), { code: "ASSIGNEE_NOT_MEMBER" });
        }
        const nextAssignee = next.assigneeId
          ? await tx.user.findUnique({ where: { id: next.assigneeId }, select: { id: true, name: true } })
          : null;
        activities.push({
          action: "ASSIGNEE_CHANGED",
          metadata: {
            fromUserId: current.assignee?.id || null,
            fromName: current.assignee?.name || null,
            toUserId: nextAssignee?.id || null,
            toName: nextAssignee?.name || null,
          },
        });
        if (nextAssignee && nextAssignee.id !== req.user.id) {
          assignmentNotification = await tx.notification.create({
            data: {
              userId: nextAssignee.id,
              type: "TASK_ASSIGNED",
              title: "Task assigned",
              message: `${req.user.name} assigned you to ${current.title}.`,
              taskId: current.id,
              metadata: { teamId: current.teamId, taskId: current.id, taskTitle: current.title, authorName: req.user.name },
            },
          });
        }
      }
      if (Object.prototype.hasOwnProperty.call(next, "dueDate")) {
        const oldDate = normalizeDate(current.dueDate);
        const newDate = normalizeDate(next.dueDate);
        if (oldDate !== newDate) activities.push({ action: "DUE_DATE_CHANGED", metadata: { from: oldDate, to: newDate } });
      }
      if (next.title !== undefined && next.title !== current.title) {
        activities.push({ action: "TITLE_CHANGED", metadata: { from: current.title, to: next.title } });
      }
      const oldDescription = (current.description || "").trim();
      if (next.description !== undefined && (next.description || "") !== oldDescription) {
        activities.push({ action: "DESCRIPTION_UPDATED", metadata: { updated: true } });
      }

      const data = {};
      for (const key of ["title", "description", "status", "priority", "assigneeId", "dueDate"]) {
        if (next[key] !== undefined) data[key] = next[key];
      }
      if (Object.prototype.hasOwnProperty.call(next, "completedAt")) data.completedAt = next.completedAt;
      if (next.status === "DONE" && current.isBlocked) {
        data.isBlocked = false;
        data.blockedReason = null;
        data.blockedAt = null;
        data.blockedById = null;
      }
      if (data.description === undefined) delete data.description;
      const saved = await tx.task.update({ where: { id: current.id }, data });
      if (activities.length) {
        await tx.taskActivity.createMany({
          data: activities.map((item) => ({
            taskId: current.id,
            actorId: req.user.id,
            action: item.action,
            metadata: item.metadata,
          })),
        });
      }
      return saved;
    });
    if (assignmentNotification) {
      sse.publish(assignmentNotification.userId, "notification", {
        id: assignmentNotification.id,
        type: assignmentNotification.type,
        title: assignmentNotification.title,
        message: assignmentNotification.message,
        taskId: updated.id,
      });
    }
    return res.json(updated);
  } catch (error) {
    if (error.code === "ASSIGNEE_NOT_MEMBER") return res.status(400).json({ code: error.code, error: error.message });
    console.error("Update task error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }
};

const deleteTask = async (req, res) => {
  const access = await assertTaskAccess(req.params.id, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  await prisma.task.delete({ where: { id: req.params.id } });
  return res.json({ message: "Task deleted successfully" });
};

module.exports = { createTask, getTasks, getTask, updateTask, deleteTask };
