const prisma = require("../config/prisma");
const { z, ZodError } = require("zod");
const { normalizeAndValidateTaskLinkUrl, detectLinkProvider, getHostname } = require("../utils/taskLinkUtils");

const getTaskAccess = async (taskId, userId) => {
  if (!z.string().uuid().safeParse(taskId).success) return null;
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) return null;
  const membership = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId: task.teamId, userId } },
  });
  return membership ? { task, membership } : null;
};

const linkSchema = z.object({
  label: z.string().trim().min(1).max(100),
  url: z.string().superRefine((value, ctx) => {
    try {
      normalizeAndValidateTaskLinkUrl(value);
    } catch (error) {
      ctx.addIssue({ code: "custom", message: error.message });
    }
  }).transform((value) => normalizeAndValidateTaskLinkUrl(value)),
}).strict();

const listLinks = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  const items = await prisma.taskLink.findMany({
    where: { taskId: req.params.taskId },
    include: { createdBy: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return res.json({
    items: items.map((item) => ({
      id: item.id,
      label: item.label,
      url: item.url,
      provider: item.provider,
      hostname: getHostname(item.url),
      createdAt: item.createdAt,
      createdBy: item.createdBy
        ? { id: item.createdBy.id, name: item.createdBy.name }
        : { id: null, name: "Deleted User", isDeleted: true },
    })),
  });
};

const createLink = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  let body;
  try {
    body = linkSchema.parse(req.body);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  let link;
  try {
    link = await prisma.$transaction(async (tx) => {
      const count = await tx.taskLink.count({ where: { taskId: req.params.taskId } });
      if (count >= 15) throw Object.assign(new Error("Task link limit reached"), { code: "TASK_LINK_LIMIT_REACHED", status: 409 });
      const provider = detectLinkProvider(body.url);
      const created = await tx.taskLink.create({
        data: {
          taskId: req.params.taskId,
          label: body.label,
          url: body.url,
          provider,
          createdById: req.user.id,
        },
        include: { createdBy: { select: { id: true, name: true } } },
      });
      await tx.taskActivity.create({
        data: {
          taskId: req.params.taskId,
          actorId: req.user.id,
          action: "LINK_ADDED",
          metadata: {
            linkId: created.id,
            label: created.label,
            provider,
            hostname: getHostname(created.url),
          },
        },
      });
      return created;
    });
  } catch (error) {
    if (error.code === "P2002") return res.status(409).json({ code: "TASK_LINK_DUPLICATE", error: "This link already exists on the task." });
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    throw error;
  }
  return res.status(201).json({
    link: {
      id: link.id,
      label: link.label,
      url: link.url,
      provider: link.provider,
      hostname: getHostname(link.url),
      createdAt: link.createdAt,
      createdBy: link.createdBy
        ? { id: link.createdBy.id, name: link.createdBy.name }
        : { id: null, name: "Deleted User", isDeleted: true },
    },
  });
};

const deleteLink = async (req, res) => {
  res.set("Cache-Control", "no-store, private");
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  try {
    await prisma.$transaction(async (tx) => {
      const link = await tx.taskLink.findFirst({
        where: { id: req.params.linkId, taskId: req.params.taskId },
      });
      if (!link) throw Object.assign(new Error("Link not found"), { code: "NOT_FOUND", status: 404 });
      const canDelete = link.createdById === req.user.id || ["OWNER", "ADMIN"].includes(access.membership.role);
      if (!canDelete) throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN", status: 403 });
      await tx.taskLink.delete({ where: { id: link.id } });
      await tx.taskActivity.create({
        data: {
          taskId: req.params.taskId,
          actorId: req.user.id,
          action: "LINK_REMOVED",
          metadata: {
            linkId: link.id,
            label: link.label,
            provider: link.provider,
            hostname: getHostname(link.url),
          },
        },
      });
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
    throw error;
  }
  return res.json({ deletedId: req.params.linkId });
};

module.exports = { listLinks, createLink, deleteLink };
