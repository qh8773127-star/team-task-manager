const crypto = require("crypto");
const { z, ZodError } = require("zod");
const prisma = require("../config/prisma");
const { getTimezoneTodayYMD, taskDueYMD } = require("../utils/myTasksDate");
const { getSubtaskProgressMap } = require("../utils/subtaskProgress");
const { getTaskLinkCountMap } = require("../utils/taskLinkProgress");
const { recordTeamAudit } = require("../utils/teamGovernance");

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const setPublicHeaders = (res) => {
  res.set({
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    "Pragma": "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
  });
};

const getManagerMembership = async (teamId, userId) => {
  if (!z.string().uuid().safeParse(teamId).success) return null;
  return prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId } },
  });
};

const safeShareStatus = (link, now = new Date()) => {
  if (link.revokedAt) return "REVOKED";
  if (link.expiresAt && link.expiresAt <= now) return "EXPIRED";
  return "ACTIVE";
};

const safeShareMetadata = (link) => ({
  id: link.id,
  label: link.label,
  expiresAt: link.expiresAt,
  revokedAt: link.revokedAt,
  status: safeShareStatus(link),
  showSubtaskProgress: link.showSubtaskProgress,
  showAssigneeNames: link.showAssigneeNames,
  viewCount: link.viewCount,
  lastViewedAt: link.lastViewedAt,
  createdBy: link.createdBy
    ? { id: link.createdBy.id, name: link.createdBy.name }
    : { id: null, name: "Deleted User", isDeleted: true },
  createdAt: link.createdAt,
});

const createSchema = z.object({
  label: z.string().trim().min(1).max(80),
  expiresInDays: z.union([z.literal(7), z.literal(30), z.literal(90), z.null()]).optional().default(30),
  showSubtaskProgress: z.boolean().optional().default(true),
  showAssigneeNames: z.boolean().optional().default(false),
}).strict();

const listShareLinks = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  const membership = await getManagerMembership(req.params.teamId, req.user.id);
  if (!membership) return res.status(404).json({ error: "Team not found." });
  if (!["OWNER", "ADMIN"].includes(membership.role)) return res.status(403).json({ error: "Forbidden." });
  const links = await prisma.teamShareLink.findMany({
    where: { teamId: req.params.teamId },
    include: { createdBy: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
  });
  return res.json({ items: links.map(safeShareMetadata) });
};

const createShareLink = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  let body;
  try {
    body = createSchema.parse(req.body);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  const membership = await getManagerMembership(req.params.teamId, req.user.id);
  if (!membership) return res.status(404).json({ error: "Team not found." });
  if (!["OWNER", "ADMIN"].includes(membership.role)) return res.status(403).json({ error: "Forbidden." });

  const now = new Date();
  const rawToken = crypto.randomBytes(32).toString("base64url");
  let link;
  try {
    link = await prisma.$transaction(async (tx) => {
      const activeCount = await tx.teamShareLink.count({
        where: {
          teamId: req.params.teamId,
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      });
      if (activeCount >= 5) throw Object.assign(new Error("Share link limit reached"), { code: "SHARE_LINK_LIMIT_REACHED", status: 409 });
      const created = await tx.teamShareLink.create({
        data: {
          teamId: req.params.teamId,
          label: body.label,
          tokenHash: hashToken(rawToken),
          createdById: req.user.id,
          expiresAt: body.expiresInDays ? new Date(now.getTime() + body.expiresInDays * 24 * 60 * 60 * 1000) : null,
          showSubtaskProgress: body.showSubtaskProgress,
          showAssigneeNames: body.showAssigneeNames,
        },
        include: { createdBy: { select: { id: true, name: true } } },
      });
      await recordTeamAudit(tx, {
        teamId: req.params.teamId,
        actorId: req.user.id,
        action: "SHARE_LINK_CREATED",
        metadata: { label: body.label, expiresAt: created.expiresAt, showSubtaskProgress: body.showSubtaskProgress, showAssigneeNames: body.showAssigneeNames },
        req,
      });
      return created;
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    throw error;
  }
  const frontendBase = String(process.env.FRONTEND_URL || "").split(",")[0].trim().replace(/\/+$/, "");
  const shareUrl = `${frontendBase || ""}/share/${rawToken}`;
  return res.status(201).json({
    shareLink: safeShareMetadata(link),
    shareUrl,
    oneTimeNotice: true,
  });
};

const revokeShareLink = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  const membership = await getManagerMembership(req.params.teamId, req.user.id);
  if (!membership) return res.status(404).json({ error: "Team not found." });
  if (!["OWNER", "ADMIN"].includes(membership.role)) return res.status(403).json({ error: "Forbidden." });
  const link = await prisma.teamShareLink.findFirst({
    where: { id: req.params.linkId, teamId: req.params.teamId },
  });
  if (!link) return res.status(404).json({ code: "NOT_FOUND", error: "Share link not found." });
  if (!link.revokedAt) {
    await prisma.$transaction(async (tx) => {
      await tx.teamShareLink.update({
        where: { id: link.id },
        data: { revokedAt: new Date() },
      });
      await recordTeamAudit(tx, {
        teamId: req.params.teamId,
        actorId: req.user.id,
        action: "SHARE_LINK_REVOKED",
        metadata: { shareLinkId: link.id, label: link.label },
        req,
      });
    });
  }
  return res.json({ ok: true, id: link.id });
};

const publicShare = async (req, res) => {
  setPublicHeaders(res);
  const token = String(req.params.token || "");
  if (!token || token.length > 200) return res.status(404).json({ error: "SHARE_LINK_INVALID" });
  const link = await prisma.teamShareLink.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { team: { select: { id: true, name: true } } },
  });
  if (!link) return res.status(404).json({ error: "SHARE_LINK_INVALID" });
  if (link.revokedAt) return res.status(410).json({ error: "SHARE_LINK_REVOKED" });
  if (link.expiresAt && link.expiresAt <= new Date()) return res.status(410).json({ error: "SHARE_LINK_EXPIRED" });

  prisma.teamShareLink.update({
    where: { id: link.id },
    data: { viewCount: { increment: 1 }, lastViewedAt: new Date() },
  }).catch((error) => console.error("Share view tracking failed:", error.message));

  const publicQuery = z.object({
    tz: z.string().trim().max(100).optional().default("UTC"),
    status: z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"]).optional(),
    search: z.string().trim().max(80).optional(),
  }).safeParse(req.query);
  if (!publicQuery.success) return res.status(400).json({ code: "VALIDATION_ERROR", error: publicQuery.error.issues[0].message });
  const query = publicQuery.data;
  let timezone = "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: query.tz }).format(new Date());
    timezone = query.tz;
  } catch {}
  const todayYMD = getTimezoneTodayYMD(timezone);

  const where = { teamId: link.teamId };
  if (query.status) where.status = query.status;
  if (query.search) where.title = { contains: query.search, mode: "insensitive" };
  const allTasks = await prisma.task.findMany({
    where,
    include: { assignee: { select: { id: true, name: true } } },
    orderBy: [{ status: "asc" }, { position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  const fullTeamTasks = await prisma.task.findMany({
    where: { teamId: link.teamId },
    select: { id: true, status: true, dueDate: true },
  });
  const truncated = allTasks.length > 200;
  const visibleTasks = allTasks.slice(0, 200);
  const progressMap = link.showSubtaskProgress
    ? await getSubtaskProgressMap(prisma, visibleTasks.map((task) => task.id))
    : null;

  const summary = {
    total: fullTeamTasks.length,
    todo: fullTeamTasks.filter((task) => task.status === "TODO").length,
    inProgress: fullTeamTasks.filter((task) => task.status === "IN_PROGRESS").length,
    inReview: fullTeamTasks.filter((task) => task.status === "IN_REVIEW").length,
    done: fullTeamTasks.filter((task) => task.status === "DONE").length,
    overdue: fullTeamTasks.filter((task) =>
      task.status !== "DONE" &&
      task.dueDate &&
      taskDueYMD(task.dueDate) < todayYMD,
    ).length,
  };
  summary.completionPercent = summary.total === 0
    ? 0
    : Math.round((summary.done / summary.total) * 100);

  const tasks = visibleTasks.map((task) => {
    const dueYMD = taskDueYMD(task.dueDate);
    const dto = {
      id: task.id,
      title: task.title,
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate,
      isOverdue: task.status !== "DONE" && Boolean(dueYMD) && dueYMD < todayYMD,
      isBlocked: task.isBlocked,
    };
    if (link.showSubtaskProgress) dto.subtaskProgress = progressMap.get(task.id) || { completed: 0, total: 0 };
    if (link.showAssigneeNames && task.assignee?.name) {
      dto.assigneeFirstName = task.assignee.name.trim().split(/\s+/)[0];
    } else {
      dto.assigneeFirstName = null;
    }
    return dto;
  });

  return res.json({
    teamName: link.team.name,
    label: link.label,
    expiresAt: link.expiresAt,
    options: {
      showSubtaskProgress: link.showSubtaskProgress,
      showAssigneeNames: link.showAssigneeNames,
    },
    summary,
    tasks,
    truncated,
  });
};

module.exports = { listShareLinks, createShareLink, revokeShareLink, publicShare };
