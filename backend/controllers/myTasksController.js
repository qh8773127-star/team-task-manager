const prisma = require("../config/prisma");
const { z, ZodError } = require("zod");
const { getTimezoneTodayYMD, taskDueYMD, classifyMyTask } = require("../utils/myTasksDate");
const { getSubtaskProgressMap } = require("../utils/subtaskProgress");
const { getTaskLinkCountMap } = require("../utils/taskLinkProgress");

const statusSchema = z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"]);
const prioritySchema = z.enum(["LOW", "MEDIUM", "HIGH"]);
const querySchema = z.object({
  tz: z.string().trim().max(100).optional().default("UTC"),
  teamId: z.string().uuid().optional(),
  priority: prioritySchema.optional(),
  status: statusSchema.optional(),
  search: z.string().trim().max(100).optional(),
  includeCompleted: z.enum(["true", "false"]).optional().default("false"),
  limitPerBucket: z.coerce.number().int().min(1).max(50).optional().default(30),
});

const priorityRank = { HIGH: 3, MEDIUM: 2, LOW: 1 };

const getMyTasks = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  let query;
  try {
    query = querySchema.parse(req.query);
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
    }
  }

  let timezone = "UTC";
  if (query.tz !== "UTC") {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: query.tz }).format(new Date());
      timezone = query.tz;
    } catch {
      timezone = "UTC";
    }
  }

  if (query.teamId) {
    const membership = await prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId: query.teamId, userId: req.user.id } },
    });
    if (!membership) return res.status(403).json({ code: "FORBIDDEN", error: "You are not a member of this team." });
  }

  const todayYMD = getTimezoneTodayYMD(timezone);
  const includeCompleted = query.includeCompleted === "true";
  const where = {
    assigneeId: req.user.id,
    team: { members: { some: { userId: req.user.id } } },
  };
  if (query.teamId) where.teamId = query.teamId;
  if (query.priority) where.priority = query.priority;
  if (query.status) where.status = query.status;
  if (query.search) where.title = { contains: query.search, mode: "insensitive" };
  if (!includeCompleted) where.status = query.status || { not: "DONE" };

  const tasks = await prisma.task.findMany({
    where,
    include: {
      team: { select: { id: true, name: true } },
      assignee: { select: { id: true, name: true } },
      creator: { select: { id: true, name: true } },
      _count: { select: { comments: { where: { deletedAt: null } } } },
    },
  });

  const teams = await prisma.team.findMany({
    where: { members: { some: { userId: req.user.id } } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const progressMap = await getSubtaskProgressMap(prisma, tasks.map((task) => task.id));
  const linkCountMap = await getTaskLinkCountMap(prisma, tasks.map((task) => task.id));

  const buckets = {
    overdue: [],
    dueToday: [],
    inReview: [],
    upcoming: [],
    noDueDate: [],
    completed: [],
  };

  for (const task of tasks) {
    const bucket = classifyMyTask({
      status: task.status,
      dueDate: task.dueDate,
      todayYMD,
      includeCompleted,
    });
    if (!bucket) continue;
    const dueYMD = taskDueYMD(task.dueDate);
    const item = {
      id: task.id,
      title: task.title,
      description: task.description,
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate,
      isOverdue: Boolean(dueYMD && dueYMD < todayYMD && task.status !== "DONE"),
      team: task.team,
      assignee: task.assignee,
      creator: task.creator,
      commentCount: task._count.comments,
      updatedAt: task.updatedAt,
      createdAt: task.createdAt,
      isBlocked: task.isBlocked,
      blockedReason: task.blockedReason,
      blockedAt: task.blockedAt,
      subtaskProgress: progressMap.get(task.id) || { completed: 0, total: 0 },
      linkCount: linkCountMap.get(task.id) || 0,
    };
    buckets[bucket].push(item);
  }

  const sortOverdue = (a, b) =>
    taskDueYMD(a.dueDate).localeCompare(taskDueYMD(b.dueDate)) ||
    (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0);
  buckets.overdue.sort(sortOverdue);
  buckets.dueToday.sort((a, b) =>
    (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0) ||
    taskDueYMD(a.dueDate).localeCompare(taskDueYMD(b.dueDate)),
  );
  buckets.inReview.sort((a, b) =>
    (taskDueYMD(a.dueDate) && taskDueYMD(a.dueDate) < todayYMD ? 0 : 1) -
    (taskDueYMD(b.dueDate) && taskDueYMD(b.dueDate) < todayYMD ? 0 : 1) ||
    taskDueYMD(a.dueDate || "9999-12-31").localeCompare(taskDueYMD(b.dueDate || "9999-12-31")),
  );
  buckets.upcoming.sort((a, b) =>
    taskDueYMD(a.dueDate).localeCompare(taskDueYMD(b.dueDate)) ||
    (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0),
  );
  buckets.noDueDate.sort((a, b) =>
    (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0) ||
    new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
  buckets.completed.sort((a, b) =>
    new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  const limit = query.limitPerBucket;
  const responseBuckets = {};
  for (const [name, items] of Object.entries(buckets)) {
    responseBuckets[name] = {
      items: items.slice(0, limit),
      total: items.length,
      hasMore: items.length > limit,
    };
  }

  const counts = {
    overdue: buckets.overdue.length,
    dueToday: buckets.dueToday.length,
    inReview: buckets.inReview.length,
    inReviewOverdue: buckets.inReview.filter((item) => item.isOverdue).length,
    upcoming: buckets.upcoming.length,
    noDueDate: buckets.noDueDate.length,
    completed: buckets.completed.length,
    blocked: tasks.filter((task) =>
      task.status !== "DONE" && task.isBlocked,
    ).length,
    activeTotal: buckets.overdue.length + buckets.dueToday.length + buckets.inReview.length +
      buckets.upcoming.length + buckets.noDueDate.length,
  };

  return res.json({
    todayYMD,
    timezone,
    counts,
    buckets: responseBuckets,
    teams,
  });
};

module.exports = { getMyTasks };
