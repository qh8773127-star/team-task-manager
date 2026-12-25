const express = require("express");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const prisma = require("../config/prisma");
const { protect } = require("../middlewares/authMiddleware");
const sse = require("../services/sseService");
const {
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
} = require("../controllers/inviteController");

const router = express.Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

const invitePerUserLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
});

const invitePerEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => String(req.body?.email || ipKeyGenerator(req.ip)).trim().toLowerCase(),
});

const resendInviteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
});

router.get("/invites/by-token", previewByToken);

router.use(protect);

router.post("/teams/:teamId/invites", invitePerUserLimiter, invitePerEmailLimiter, createInvite);
router.get("/teams/:teamId/invites", listTeamInvites);
router.delete("/teams/:teamId/invites/:inviteId", revokeInvite);
router.post("/teams/:teamId/invites/:inviteId/resend", resendInviteLimiter, resendInvite);
router.get("/invites/me", listMyInvites);
router.post("/invites/:inviteId/accept", acceptInvite);
router.post("/invites/:inviteId/reject", rejectInvite);
router.get("/notifications", listNotifications);
router.patch("/notifications/read-all", markAllNotificationsRead);
router.patch("/notifications/:id/read", markNotificationRead);
router.get("/notifications/stream", async (req, res) => {
  res.status(200);
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();

  const unreadCount = await prisma.notification.count({
    where: { userId: req.user.id, isRead: false },
  });
  res.write(`event: connected\n`);
  res.write(`data: ${JSON.stringify({ unreadCount, timestamp: new Date().toISOString() })}\n\n`);

  const sessionId = require("crypto").createHash("sha256").update(req.sessionID).digest("hex");
  sse.addConnection(req.user.id, sessionId, res);
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 25_000);
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearInterval(heartbeat);
    sse.removeConnection(req.user.id, sessionId, res);
  };
  req.on("close", cleanup);
  res.on("error", cleanup);
});

module.exports = router;
