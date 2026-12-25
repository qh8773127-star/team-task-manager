const { Prisma } = require("@prisma/client");

const runSerializableTx = async (prisma, fn, maxRetries = 5) => {
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      return await prisma.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 5000,
        timeout: 10000,
      });
    } catch (error) {
      if (error.code !== "P2034" || attempt === maxRetries) throw error;
      const jitter = 20 + Math.floor(Math.random() * 61);
      await new Promise((resolve) => setTimeout(resolve, jitter * attempt));
    }
  }
};

const recordTeamAudit = async (tx, { teamId, actorId, targetUserId, action, metadata = {}, req }) => {
  const ipAddress = req?.ip ? String(req.ip).slice(0, 64) : null;
  const userAgent = req?.headers?.["user-agent"]
    ? String(req.headers["user-agent"]).slice(0, 200)
    : null;
  return tx.teamAuditLog.create({
    data: {
      teamId,
      actorId: actorId || null,
      targetUserId: targetUserId || null,
      action,
      metadata,
      ipAddress,
      userAgent,
    },
  });
};

module.exports = { runSerializableTx, recordTeamAudit };
