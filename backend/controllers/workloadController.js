const prisma = require("../config/prisma");
const { z, ZodError } = require("zod");
const { getTimezoneTodayYMD, taskDueYMD } = require("../utils/myTasksDate");

const emptyMetrics = () => ({
  openTotal: 0,
  todo: 0,
  inProgress: 0,
  inReview: 0,
  overdue: 0,
  blocked: 0,
  completedLast7d: 0,
});

const workloadQuery = z.object({
  tz: z.string().trim().max(100).optional().default("UTC"),
}).strict();

const getWorkload = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  const teamId = req.params.teamId;
  if (!z.string().uuid().safeParse(teamId).success) {
    return res.status(400).json({ code: "VALIDATION_ERROR", error: "Invalid team ID." });
  }
  let query;
  try {
    query = workloadQuery.parse(req.query);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  const membership = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId: req.user.id } },
  });
  if (!membership) return res.status(404).json({ code: "NOT_FOUND", error: "Team not found." });
  if (!["OWNER", "ADMIN"].includes(membership.role)) return res.status(403).json({ code: "FORBIDDEN", error: "Forbidden." });

  let timezone = "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: query.tz }).format(new Date());
    timezone = query.tz;
  } catch {}
  const todayYMD = getTimezoneTodayYMD(timezone);
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [members, tasks] = await Promise.all([
    prisma.teamMember.findMany({
      where: { teamId },
      include: { user: { select: { id: true, name: true } } },
    }),
    prisma.task.findMany({
      where: { teamId },
      select: {
        assigneeId: true,
        status: true,
        isBlocked: true,
        dueDate: true,
        completedAt: true,
        updatedAt: true,
      },
    }),
  ]);

  const activeIds = new Set(members.map((member) => member.userId));
  const bucketMap = new Map();
  const unassigned = emptyMetrics();
  const formerMembers = emptyMetrics();

  const addTask = (metrics, task) => {
    const isDone = task.status === "DONE";
    if (!isDone) {
      metrics.openTotal += 1;
      if (task.status === "TODO") metrics.todo += 1;
      if (task.status === "IN_PROGRESS") metrics.inProgress += 1;
      if (task.status === "IN_REVIEW") metrics.inReview += 1;
      if (task.dueDate && taskDueYMD(task.dueDate) < todayYMD) metrics.overdue += 1;
      if (task.isBlocked) metrics.blocked += 1;
    } else {
      const completedAt = task.completedAt || task.updatedAt;
      if (completedAt && completedAt >= sevenDaysAgo) metrics.completedLast7d += 1;
    }
  };

  for (const member of members) bucketMap.set(member.userId, emptyMetrics());
  for (const task of tasks) {
    if (!task.assigneeId) {
      addTask(unassigned, task);
    } else if (!activeIds.has(task.assigneeId)) {
      addTask(formerMembers, task);
    } else {
      addTask(bucketMap.get(task.assigneeId), task);
    }
  }

  const memberRows = members.map((member) => ({
    userId: member.userId,
    name: member.user?.name || "Deleted User",
    role: member.role,
    ...bucketMap.get(member.userId),
  })).sort((a, b) =>
    b.overdue - a.overdue ||
    b.openTotal - a.openTotal ||
    a.name.localeCompare(b.name),
  );

  const sumMetrics = (rows) => rows.reduce((summary, row) => {
    for (const key of ["openTotal", "todo", "inProgress", "inReview", "overdue", "blocked", "completedLast7d"]) {
      summary[key] += row[key];
    }
    return summary;
  }, emptyMetrics());

  const summary = sumMetrics([
    ...memberRows,
    unassigned,
    formerMembers,
  ]);

  return res.json({
    teamTotalTasks: tasks.length,
    todayYMD,
    timezone,
    generatedAt: now,
    summary,
    members: memberRows,
    unassigned,
    formerMembers,
  });
};

module.exports = { getWorkload };
