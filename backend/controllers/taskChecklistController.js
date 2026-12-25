const prisma = require("../config/prisma");
const { z, ZodError } = require("zod");
const sse = require("../services/sseService");
const { getSubtaskProgressMap } = require("../utils/subtaskProgress");

const normalizeTitle = (value) =>
  String(value || "").replace(/\r\n/g, " ").replace(/\r/g, " ").replace(/\n/g, " ").trim();

const getTaskAccess = async (taskId, userId) => {
  if (!z.string().uuid().safeParse(taskId).success) return null;
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: {
      assignee: { select: { id: true, name: true } },
      creator: { select: { id: true, name: true } },
      blockedBy: { select: { id: true, name: true } },
    },
  });
  if (!task) return null;
  const membership = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId: task.teamId, userId } },
  });
  return membership ? { task, membership } : null;
};

const progressFor = async (taskId) => {
  const map = await getSubtaskProgressMap(prisma, [taskId]);
  return map.get(taskId) || { completed: 0, total: 0 };
};

const notifyParticipants = async (tx, task, actorId, type, title, message, metadata) => {
  const ids = new Set();
  if (task.assigneeId) ids.add(task.assigneeId);
  if (task.creatorId) ids.add(task.creatorId);
  ids.delete(actorId);
  const members = await tx.teamMember.findMany({
    where: { teamId: task.teamId, userId: { in: Array.from(ids) } },
    select: { userId: true },
  });
  const notifications = [];
  for (const member of members) {
    notifications.push(await tx.notification.create({
      data: {
        userId: member.userId,
        type,
        title,
        message,
        taskId: task.id,
        metadata: { teamId: task.teamId, taskId: task.id, taskTitle: task.title, ...metadata },
      },
    }));
  }
  return notifications;
};

const blockSchema = z.discriminatedUnion("isBlocked", [
  z.object({
    isBlocked: z.literal(true),
    reason: z.string().transform(normalizeTitle).pipe(z.string().min(3).max(500)),
  }).strict(),
  z.object({ isBlocked: z.literal(false) }).strict(),
]);

const setTaskBlock = async (req, res) => {
  let body;
  try {
    body = blockSchema.parse(req.body);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  const { task } = access;
  if (body.isBlocked && task.status === "DONE") {
    return res.status(409).json({ code: "CANNOT_BLOCK_COMPLETED_TASK", error: "Completed tasks cannot be blocked." });
  }

  let notifications = [];
  let updated;
  try {
    await prisma.$transaction(async (tx) => {
      const current = await tx.task.findUnique({ where: { id: task.id } });
      if (body.isBlocked) {
        if (current.isBlocked && current.blockedReason === body.reason) {
          updated = current;
          return;
        }
        const previousReason = current.blockedReason;
        const now = new Date();
        updated = await tx.task.update({
          where: { id: task.id },
          data: {
            isBlocked: true,
            blockedReason: body.reason,
            blockedAt: current.blockedAt || now,
            blockedById: req.user.id,
          },
        });
        await tx.taskActivity.create({
          data: {
            taskId: task.id,
            actorId: req.user.id,
            action: "TASK_BLOCKED",
            metadata: current.isBlocked
              ? { reason: body.reason, previousReason, updatedReason: true }
              : { reason: body.reason },
          },
        });
        notifications = await notifyParticipants(
          tx,
          task,
          req.user.id,
          "TASK_BLOCKED",
          "Task blocked",
          `${req.user.name} blocked ${task.title}.`,
          { reason: body.reason },
        );
      } else {
        if (!current.isBlocked) {
          updated = current;
          return;
        }
        const previousReason = current.blockedReason;
        updated = await tx.task.update({
          where: { id: task.id },
          data: { isBlocked: false, blockedReason: null, blockedAt: null, blockedById: null },
        });
        await tx.taskActivity.create({
          data: {
            taskId: task.id,
            actorId: req.user.id,
            action: "TASK_UNBLOCKED",
            metadata: { previousReason, clearedBy: "manual" },
          },
        });
        notifications = await notifyParticipants(
          tx,
          task,
          req.user.id,
          "TASK_UNBLOCKED",
          "Task unblocked",
          `${req.user.name} unblocked ${task.title}.`,
          { previousReason },
        );
      }
    });
  } catch (error) {
    console.error("Set task blocked error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }

  for (const notification of notifications) {
    sse.publish(notification.userId, "notification", {
      id: notification.id,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      taskId: task.id,
    });
  }
  return res.json({
    id: updated.id,
    isBlocked: updated.isBlocked,
    blockedReason: updated.blockedReason,
    blockedAt: updated.blockedAt,
  });
};

const subtaskCreateSchema = z.object({
  title: z.string().transform(normalizeTitle).pipe(z.string().min(1).max(200)),
}).strict();

const getSubtasks = async (req, res) => {
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  const items = await prisma.taskSubtask.findMany({
    where: { taskId: req.params.taskId },
    include: {
      completedBy: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
    },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return res.json({
    items: items.map((item) => ({
      id: item.id,
      title: item.title,
      isCompleted: item.isCompleted,
      completedAt: item.completedAt,
      completedBy: item.completedBy
        ? { id: item.completedBy.id, name: item.completedBy.name, isDeleted: false }
        : item.completedById ? { id: null, name: "Deleted User", isDeleted: true } : null,
      position: item.position,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    })),
    progress: await progressFor(req.params.taskId),
  });
};

const createSubtask = async (req, res) => {
  let body;
  try {
    body = subtaskCreateSchema.parse(req.body);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  let subtask;
  try {
    subtask = await prisma.$transaction(async (tx) => {
      const count = await tx.taskSubtask.count({ where: { taskId: req.params.taskId } });
      if (count >= 50) throw Object.assign(new Error("Subtask limit reached"), { code: "SUBTASK_LIMIT_REACHED", status: 409 });
      const max = await tx.taskSubtask.aggregate({
        where: { taskId: req.params.taskId },
        _max: { position: true },
      });
      const created = await tx.taskSubtask.create({
        data: {
          taskId: req.params.taskId,
          title: body.title,
          position: (max._max.position ?? 0) + 1024,
          createdById: req.user.id,
        },
      });
      await tx.taskActivity.create({
        data: {
          taskId: req.params.taskId,
          actorId: req.user.id,
          action: "SUBTASK_ADDED",
          metadata: { subtaskId: created.id, title: created.title },
        },
      });
      return created;
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    throw error;
  }
  return res.status(201).json({ subtask, progress: await progressFor(req.params.taskId) });
};

const subtaskUpdateSchema = z.object({
  title: z.string().transform(normalizeTitle).pipe(z.string().min(1).max(200)).optional(),
  isCompleted: z.boolean().optional(),
}).strict().refine((value) => value.title !== undefined || value.isCompleted !== undefined, {
  message: "At least one field is required.",
});

const updateSubtask = async (req, res) => {
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  let body;
  try {
    body = subtaskUpdateSchema.parse(req.body);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  const result = await prisma.$transaction(async (tx) => {
    const current = await tx.taskSubtask.findFirst({
      where: { id: req.params.subtaskId, taskId: req.params.taskId },
    });
    if (!current) throw Object.assign(new Error("Subtask not found"), { status: 404, code: "NOT_FOUND" });
    const data = {};
    if (body.title !== undefined && body.title !== current.title) data.title = body.title;
    if (body.isCompleted !== undefined && body.isCompleted !== current.isCompleted) {
      data.isCompleted = body.isCompleted;
      data.completedAt = body.isCompleted ? new Date() : null;
      data.completedById = body.isCompleted ? req.user.id : null;
      await tx.taskActivity.create({
        data: {
          taskId: req.params.taskId,
          actorId: req.user.id,
          action: body.isCompleted ? "SUBTASK_COMPLETED" : "SUBTASK_REOPENED",
          metadata: { subtaskId: current.id, title: body.title !== undefined ? body.title : current.title },
        },
      });
    }
    const subtask = await tx.taskSubtask.update({
      where: { id: current.id },
      data,
    });
    return subtask;
  }).catch((error) => {
    if (error.status) return { error };
    throw error;
  });
  if (result.error) return res.status(result.error.status).json({ code: result.error.code, error: result.error.message });
  return res.json({ subtask: result, progress: await progressFor(req.params.taskId) });
};

const moveSubtask = async (req, res) => {
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  let body;
  try {
    body = z.object({
      afterSubtaskId: z.string().uuid().nullable().optional(),
      beforeSubtaskId: z.string().uuid().nullable().optional(),
    }).strict().parse(req.body);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  if (body.afterSubtaskId === req.params.subtaskId || body.beforeSubtaskId === req.params.subtaskId ||
      (body.afterSubtaskId && body.beforeSubtaskId && body.afterSubtaskId === body.beforeSubtaskId)) {
    return res.status(400).json({ code: "INVALID_NEIGHBORS", error: "Invalid move neighbors." });
  }
  let rebalanced = false;
  let subtask;
  try {
    subtask = await prisma.$transaction(async (tx) => {
      const current = await tx.taskSubtask.findFirst({
        where: { id: req.params.subtaskId, taskId: req.params.taskId },
      });
      if (!current) throw Object.assign(new Error("Subtask not found"), { status: 404, code: "NOT_FOUND" });
      const ids = [body.afterSubtaskId, body.beforeSubtaskId].filter(Boolean);
      const neighbors = ids.length ? await tx.taskSubtask.findMany({ where: { id: { in: ids }, taskId: req.params.taskId } }) : [];
      if (neighbors.length !== ids.length) throw Object.assign(new Error("Neighbor is stale"), { status: 409, code: "STALE_NEIGHBOR" });
      const after = body.afterSubtaskId ? neighbors.find((item) => item.id === body.afterSubtaskId) : null;
      const before = body.beforeSubtaskId ? neighbors.find((item) => item.id === body.beforeSubtaskId) : null;
      let position;
      if (!after && !before) position = 1024;
      else if (!after) position = before.position > 1 ? before.position / 2 : before.position - 1024;
      else if (!before) position = after.position + 1024;
      else {
        if (after.position >= before.position) throw Object.assign(new Error("Neighbor order stale"), { status: 409, code: "STALE_ORDER" });
        position = (after.position + before.position) / 2;
      }
      if (!Number.isFinite(position) || position <= 0.001 || (after && before && Math.abs(before.position - after.position) < 0.001)) {
        const rows = await tx.taskSubtask.findMany({
          where: { taskId: req.params.taskId },
          orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        });
        for (let index = 0; index < rows.length; index += 1) {
          await tx.taskSubtask.update({ where: { id: rows[index].id }, data: { position: (index + 1) * 1024 } });
        }
        rebalanced = true;
        const refreshedAfter = body.afterSubtaskId ? await tx.taskSubtask.findUnique({ where: { id: body.afterSubtaskId } }) : null;
        const refreshedBefore = body.beforeSubtaskId ? await tx.taskSubtask.findUnique({ where: { id: body.beforeSubtaskId } }) : null;
        if (!refreshedAfter && !refreshedBefore) position = 1024;
        else if (!refreshedAfter) position = refreshedBefore.position / 2;
        else if (!refreshedBefore) position = refreshedAfter.position + 1024;
        else position = (refreshedAfter.position + refreshedBefore.position) / 2;
      }
      return tx.taskSubtask.update({ where: { id: current.id }, data: { position } });
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    throw error;
  }
  return res.json({ subtask, rebalanced });
};

const deleteSubtask = async (req, res) => {
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  try {
    await prisma.$transaction(async (tx) => {
      const current = await tx.taskSubtask.findFirst({
        where: { id: req.params.subtaskId, taskId: req.params.taskId },
      });
      if (!current) throw Object.assign(new Error("Subtask not found"), { status: 404, code: "NOT_FOUND" });
      await tx.taskSubtask.delete({ where: { id: current.id } });
      await tx.taskActivity.create({
        data: {
          taskId: req.params.taskId,
          actorId: req.user.id,
          action: "SUBTASK_REMOVED",
          metadata: { subtaskId: current.id, title: current.title },
        },
      });
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    throw error;
  }
  return res.json({ deletedId: req.params.subtaskId, progress: await progressFor(req.params.taskId) });
};

module.exports = { setTaskBlock, getSubtasks, createSubtask, updateSubtask, moveSubtask, deleteSubtask };
