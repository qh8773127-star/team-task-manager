const prisma = require("../config/prisma");
const { z, ZodError } = require("zod");
const sse = require("../services/sseService");
const { getTimezoneTodayYMD, taskDueYMD } = require("../utils/myTasksDate");
const { getSubtaskProgressMap } = require("../utils/subtaskProgress");
const { getTaskLinkCountMap } = require("../utils/taskLinkProgress");

const statuses = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"];
const priorities = ["LOW", "MEDIUM", "HIGH"];

const moveSchema = z.object({
  status: z.enum(statuses),
  afterTaskId: z.string().uuid().nullable().optional(),
  beforeTaskId: z.string().uuid().nullable().optional(),
}).strict();

const boardQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  assignee: z.union([z.literal("me"), z.literal("unassigned"), z.string().uuid()]).optional(),
  priority: z.string().optional(),
  due: z.enum(["overdue", "today", "upcoming", "no_due_date"]).optional(),
  tz: z.string().trim().max(100).optional().default("UTC"),
  doneLimit: z.coerce.number().int().min(1).max(100).optional().default(50),
  blocked: z.enum(["true", "false"]).optional(),
});

const getTeamBoard = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  const teamId = req.params.teamId;
  if (!z.string().uuid().safeParse(teamId).success) {
    return res.status(400).json({ code: "VALIDATION_ERROR", error: "Invalid team ID." });
  }
  let query;
  try {
    query = boardQuerySchema.parse(req.query);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  const membership = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId: req.user.id } },
  });
  if (!membership) return res.status(403).json({ code: "FORBIDDEN", error: "You are not a member of this team." });

  let timezone = "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: query.tz }).format(new Date());
    timezone = query.tz;
  } catch {}
  const todayYMD = getTimezoneTodayYMD(timezone);

  const where = { teamId };
  if (query.search) where.title = { contains: query.search, mode: "insensitive" };
  if (query.assignee === "me") where.assigneeId = req.user.id;
  if (query.assignee === "unassigned") where.assigneeId = null;
  if (query.assignee && query.assignee !== "me" && query.assignee !== "unassigned") {
    const assigneeMember = await prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId, userId: query.assignee } },
    });
    if (!assigneeMember) return res.status(400).json({ code: "VALIDATION_ERROR", error: "Assignee is not an active team member." });
    where.assigneeId = query.assignee;
  }
  if (query.priority) {
    const values = [...new Set(query.priority.split(",").map((value) => value.trim()).filter(Boolean))];
    if (!values.length || values.some((value) => !priorities.includes(value))) {
      return res.status(400).json({ code: "VALIDATION_ERROR", error: "Invalid priority filter." });
    }
    where.priority = values.length === 1 ? values[0] : { in: values };
  }

  if (query.due) {
    if (query.due === "no_due_date") where.dueDate = null;
    if (query.due === "today") where.dueDate = new Date(`${todayYMD}T00:00:00.000Z`);
    if (query.due === "overdue") {
      where.dueDate = { lt: new Date(`${todayYMD}T00:00:00.000Z`) };
      where.status = { not: "DONE" };
    }
    if (query.blocked === "true") where.isBlocked = true;
    if (query.blocked === "false") where.isBlocked = false;
    if (query.due === "upcoming") where.dueDate = { gt: new Date(`${todayYMD}T00:00:00.000Z`) };
  }

  const tasks = await prisma.task.findMany({
    where,
    include: {
      assignee: { select: { id: true, name: true } },
      creator: { select: { id: true, name: true } },
      blockedBy: { select: { id: true, name: true } },
      _count: { select: { comments: { where: { deletedAt: null } } } },
    },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });

  const doneTasks = tasks.filter((task) => task.status === "DONE");
  const progressMap = await getSubtaskProgressMap(prisma, tasks.map((task) => task.id));
  const linkCountMap = await getTaskLinkCountMap(prisma, tasks.map((task) => task.id));
  const columns = {};
  for (const status of statuses) {
    const items = status === "DONE"
      ? doneTasks
      : tasks.filter((task) => task.status === status);
    const visible = status === "DONE" ? items.slice(0, query.doneLimit) : items;
    columns[status] = visible.map((task) => ({
      id: task.id,
      title: task.title,
      description: task.description,
      status: task.status,
      priority: task.priority,
      position: task.position,
      dueDate: task.dueDate,
      isOverdue: task.status !== "DONE" && Boolean(task.dueDate) &&
        taskDueYMD(task.dueDate) < todayYMD,
      assignee: task.assignee,
      creator: task.creator,
      commentCount: task._count.comments,
      updatedAt: task.updatedAt,
      createdAt: task.createdAt,
      isBlocked: task.isBlocked,
      blockedReason: task.blockedReason,
      blockedAt: task.blockedAt,
      blockedBy: task.blockedBy ? { id: task.blockedBy.id, name: task.blockedBy.name } : null,
      subtaskProgress: progressMap.get(task.id) || { completed: 0, total: 0 },
      linkCount: linkCountMap.get(task.id) || 0,
    }));
  }

  return res.json({
    timezone,
    todayYMD,
    columns,
    counts: Object.fromEntries(statuses.map((status) => [status, columns[status].length])),
    doneTotal: doneTasks.length,
    doneHasMore: doneTasks.length > query.doneLimit,
  });
};

const rebalanceColumn = async (tx, teamId, status) => {
  const column = await tx.task.findMany({
    where: { teamId, status },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  for (let index = 0; index < column.length; index += 1) {
    await tx.task.update({
      where: { id: column[index].id },
      data: { position: (index + 1) * 1024 },
    });
  }
  return column;
};

const moveTask = async (req, res) => {
  let body;
  try {
    body = moveSchema.parse(req.body);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  const taskId = req.params.taskId;
  if (!z.string().uuid().safeParse(taskId).success) {
    return res.status(400).json({ code: "VALIDATION_ERROR", error: "Invalid task ID." });
  }
  if (body.afterTaskId === taskId || body.beforeTaskId === taskId ||
      (body.afterTaskId && body.beforeTaskId && body.afterTaskId === body.beforeTaskId)) {
    return res.status(400).json({ code: "INVALID_NEIGHBORS", error: "Invalid move neighbors." });
  }

  let moved;
  let rebalanced = false;
  try {
    moved = await prisma.$transaction(async (tx) => {
      const target = await tx.task.findUnique({ where: { id: taskId } });
      if (!target) throw Object.assign(new Error("Task not found"), { status: 404, code: "NOT_FOUND" });
      const membership = await tx.teamMember.findUnique({
        where: { teamId_userId: { teamId: target.teamId, userId: req.user.id } },
      });
      if (!membership) throw Object.assign(new Error("Forbidden"), { status: 403, code: "FORBIDDEN" });

      const neighborIds = [body.afterTaskId, body.beforeTaskId].filter(Boolean);
      const neighbors = neighborIds.length
        ? await tx.task.findMany({ where: { id: { in: neighborIds } } })
        : [];
      if (neighbors.length !== neighborIds.length) {
        throw Object.assign(new Error("Neighbor is stale"), { status: 409, code: "STALE_NEIGHBOR" });
      }
      for (const neighbor of neighbors) {
        if (neighbor.teamId !== target.teamId || neighbor.status !== body.status) {
          throw Object.assign(new Error("Neighbor is not in the target column"), { status: 409, code: "STALE_NEIGHBOR" });
        }
      }

      const after = body.afterTaskId ? neighbors.find((item) => item.id === body.afterTaskId) : null;
      const before = body.beforeTaskId ? neighbors.find((item) => item.id === body.beforeTaskId) : null;
      let newPosition;
      if (!after && !before) {
        newPosition = 1024;
      } else if (!after && before) {
        newPosition = before.position > 1 ? before.position / 2 : before.position - 1024;
      } else if (after && !before) {
        newPosition = after.position + 1024;
      } else {
        if (after.position >= before.position) {
          throw Object.assign(new Error("Neighbors are stale"), { status: 409, code: "STALE_ORDER" });
        }
        newPosition = (after.position + before.position) / 2;
      }

      if (!Number.isFinite(newPosition) || newPosition <= 0.001 ||
          (after && before && Math.abs(before.position - after.position) < 0.001)) {
        await rebalanceColumn(tx, target.teamId, body.status);
        rebalanced = true;
        const afterRebalance = body.afterTaskId
          ? await tx.task.findUnique({ where: { id: body.afterTaskId } })
          : null;
        const beforeRebalance = body.beforeTaskId
          ? await tx.task.findUnique({ where: { id: body.beforeTaskId } })
          : null;
        if (afterRebalance && beforeRebalance && afterRebalance.position >= beforeRebalance.position) {
          throw Object.assign(new Error("Neighbors are stale"), { status: 409, code: "STALE_ORDER" });
        }
        if (!afterRebalance && !beforeRebalance) newPosition = 1024;
        else if (!afterRebalance && beforeRebalance) newPosition = beforeRebalance.position / 2;
        else if (afterRebalance && !beforeRebalance) newPosition = afterRebalance.position + 1024;
        else newPosition = (afterRebalance.position + beforeRebalance.position) / 2;
      }

      const oldStatus = target.status;
      let completedAtUpdate = {};
      if (body.status === "DONE" && oldStatus !== "DONE") completedAtUpdate.completedAt = new Date();
      if (body.status !== "DONE" && oldStatus === "DONE") completedAtUpdate.completedAt = null;
      let autoUnblocked = false;
      if (body.status === "DONE" && target.isBlocked) autoUnblocked = true;
      const updated = await tx.task.update({
        where: { id: taskId },
        data: {
          status: body.status,
          position: newPosition,
          ...completedAtUpdate,
          ...(autoUnblocked ? {
            isBlocked: false,
            blockedReason: null,
            blockedAt: null,
            blockedById: null,
          } : {}),
        },
      });
      if (oldStatus !== body.status) {
        await tx.taskActivity.create({
          data: {
            taskId,
            actorId: req.user.id,
            action: "STATUS_CHANGED",
            metadata: { from: oldStatus, to: body.status },
          },
        });
      }
      if (autoUnblocked) {
        await tx.taskActivity.create({
          data: {
            taskId,
            actorId: req.user.id,
            action: "TASK_UNBLOCKED",
            metadata: { previousReason: target.blockedReason, clearedBy: "task_completed" },
          },
        });
      }
      return updated;
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    console.error("Move task error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }

  return res.json({ task: moved, rebalanced });
};

module.exports = { getTeamBoard, moveTask };
