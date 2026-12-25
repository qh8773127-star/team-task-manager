const getTaskLinkCountMap = async (prisma, taskIds) => {
  if (!taskIds.length) return new Map(taskIds.map((id) => [id, 0]));
  const rows = await prisma.taskLink.groupBy({
    by: ["taskId"],
    where: { taskId: { in: taskIds } },
    _count: { _all: true },
  });
  const map = new Map(taskIds.map((id) => [id, 0]));
  for (const row of rows) map.set(row.taskId, row._count._all);
  return map;
};

module.exports = { getTaskLinkCountMap };
