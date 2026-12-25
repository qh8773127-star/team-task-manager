const prisma = require("../config/prisma");
const { z, ZodError } = require("zod");
const sse = require("../services/sseService");

const commentSchema = z.object({
  body: z.string().transform((value) => value.replace(/\r\n/g, "\n").trim()).pipe(z.string().min(1).max(2000)),
  mentionedUserIds: z.array(z.string().uuid()).max(50).optional(),
});

const getTaskAccess = async (taskId, userId) => {
  if (!z.string().uuid().safeParse(taskId).success) return null;
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: {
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

const encodeCursor = (createdAt, id) =>
  Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), id }), "utf8").toString("base64");

const decodeCursor = (cursor) => {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64").toString("utf8"));
    const createdAt = new Date(parsed.createdAt);
    if (!parsed.id || Number.isNaN(createdAt.getTime()) || !z.string().uuid().safeParse(parsed.id).success) return null;
    return { createdAt, id: parsed.id };
  } catch {
    return null;
  }
};

const cursorWhere = (cursor) => cursor ? {
  OR: [
    { createdAt: { lt: cursor.createdAt } },
    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
  ],
} : {};

const createComment = async (req, res) => {
  try {
    const data = commentSchema.parse(req.body);
    const access = await getTaskAccess(req.params.taskId, req.user.id);
    if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
    const { task } = access;
    let comment;
    let notifications = [];
    await prisma.$transaction(async (tx) => {
      comment = await tx.taskComment.create({
        data: { taskId: task.id, authorId: req.user.id, body: data.body },
        include: { author: { select: { id: true, name: true } } },
      });
      const candidateIds = new Set();
      if (task.assigneeId) candidateIds.add(task.assigneeId);
      if (task.creatorId) candidateIds.add(task.creatorId);
      for (const id of data.mentionedUserIds || []) candidateIds.add(id);
      candidateIds.delete(req.user.id);

      const members = await tx.teamMember.findMany({
        where: { teamId: task.teamId, userId: { in: Array.from(candidateIds) } },
        select: { userId: true },
      });
      const activeIds = new Set(members.map((member) => member.userId));
      const mentioned = new Set(data.mentionedUserIds || []);
      const snippet = data.body.length > 120 ? `${data.body.slice(0, 117)}...` : data.body;
      for (const userId of activeIds) {
        const type = mentioned.has(userId) ? "TASK_MENTION" : "TASK_COMMENT";
        const notification = await tx.notification.create({
          data: {
            userId,
            type,
            title: mentioned.has(userId) ? "You were mentioned in a task" : "New task comment",
            message: `${req.user.name} commented on ${task.title}.`,
            taskId: task.id,
            metadata: {
              teamId: task.teamId,
              taskId: task.id,
              taskTitle: task.title,
              commentId: comment.id,
              authorName: req.user.name,
              snippet,
            },
          },
        });
        notifications.push(notification);
      }
    });
    for (const notification of notifications) {
      sse.publish(notification.userId, "notification", {
        id: notification.id,
        type: notification.type,
        title: notification.title,
        message: notification.message,
        taskId: task.id,
      });
    }
    return res.status(201).json({
      id: comment.id,
      body: comment.body,
      editedAt: comment.editedAt,
      createdAt: comment.createdAt,
      author: comment.author ? { id: comment.author.id, name: comment.author.name, isDeleted: false } : { id: null, name: "Deleted User", isDeleted: true },
    });
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
    if (error.code === "P2002") return res.status(409).json({ code: "CONFLICT", error: "A unique constraint was violated." });
    console.error("Create comment error:", error);
    return res.status(500).json({ code: "SERVER_ERROR", error: "Server error" });
  }
};

const updateComment = async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.commentId).success) {
    return res.status(400).json({ code: "VALIDATION_ERROR", error: "Invalid comment ID." });
  }
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  let data;
  try {
    data = commentSchema.pick({ body: true }).parse(req.body);
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ code: "VALIDATION_ERROR", error: error.issues[0].message });
  }
  const comment = await prisma.taskComment.findUnique({ where: { id: req.params.commentId } });
  if (!comment || comment.taskId !== req.params.taskId || comment.deletedAt) return res.status(404).json({ code: "NOT_FOUND", error: "Comment not found." });
  if (comment.authorId !== req.user.id) return res.status(403).json({ code: "FORBIDDEN", error: "Only the comment author can edit this comment." });
  if (comment.body === data.body) return res.status(200).json({ id: comment.id, body: comment.body, editedAt: comment.editedAt });
  const updated = await prisma.taskComment.update({
    where: { id: comment.id },
    data: { body: data.body, editedAt: new Date() },
  });
  return res.json({ id: updated.id, body: updated.body, editedAt: updated.editedAt });
};

const deleteComment = async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.commentId).success) {
    return res.status(400).json({ code: "VALIDATION_ERROR", error: "Invalid comment ID." });
  }
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  const comment = await prisma.taskComment.findUnique({ where: { id: req.params.commentId } });
  if (!comment || comment.taskId !== req.params.taskId || comment.deletedAt) return res.status(404).json({ code: "NOT_FOUND", error: "Comment not found." });
  const canDelete = comment.authorId === req.user.id || ["OWNER", "ADMIN"].includes(access.membership.role);
  if (!canDelete) return res.status(403).json({ code: "FORBIDDEN", error: "You cannot delete this comment." });
  await prisma.taskComment.update({ where: { id: comment.id }, data: { deletedAt: new Date() } });
  return res.json({ ok: true, id: comment.id });
};

const timeline = async (req, res) => {
  res.set("Cache-Control", "no-store");
  const access = await getTaskAccess(req.params.taskId, req.user.id);
  if (!access) return res.status(404).json({ code: "NOT_FOUND", error: "Task not found." });
  const filter = ["all", "comments", "activity"].includes(req.query.filter) ? req.query.filter : "all";
  const limit = Math.min(50, Math.max(1, Number(req.query.limit || 30)));
  if (!Number.isInteger(limit)) return res.status(400).json({ code: "VALIDATION_ERROR", error: "Invalid limit." });
  const cursor = req.query.cursor ? decodeCursor(String(req.query.cursor)) : null;
  if (req.query.cursor && !cursor) return res.status(400).json({ code: "INVALID_CURSOR", error: "Invalid pagination cursor." });

  const where = cursorWhere(cursor);
  const comments = filter === "activity" ? [] : await prisma.taskComment.findMany({
    where: { taskId: req.params.taskId, deletedAt: null, ...where },
    include: { author: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });
  const activities = filter === "comments" ? [] : await prisma.taskActivity.findMany({
    where: { taskId: req.params.taskId, ...where },
    include: { actor: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });

  const rows = [
    ...comments.map((item) => ({
      type: "comment",
      id: item.id,
      createdAt: item.createdAt,
      editedAt: item.editedAt,
      body: item.body,
      author: item.author ? { id: item.author.id, name: item.author.name, isDeleted: false } : { id: null, name: "Deleted User", isDeleted: true },
    })),
    ...activities.map((item) => ({
      type: "activity",
      id: item.id,
      createdAt: item.createdAt,
      action: item.action,
      metadata: item.metadata,
      actor: item.actor ? { id: item.actor.id, name: item.actor.name, isDeleted: false } : { id: null, name: "Deleted User", isDeleted: true },
    })),
  ].sort((a, b) =>
    b.createdAt.getTime() - a.createdAt.getTime() ||
    String(b.id).localeCompare(String(a.id)) ||
    a.type.localeCompare(b.type),
  );

  const sliced = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  const last = sliced[sliced.length - 1];
  return res.json({
    items: sliced,
    hasMore,
    nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
  });
};

module.exports = { createComment, updateComment, deleteComment, timeline };
