const getSubtaskProgressMap = async (prisma, taskIds) => {
  if (!taskIds.length) return new Map();
  const rows = await prisma.taskSubtask.groupBy({
    by: ["taskId", "isCompleted"],
    where: { taskId: { in: taskIds } },
    _count: { _all: true },
  });
  const map = new Map(taskIds.map((taskId) => [taskId, { completed: 0, total: 0 }]));
  for (const row of rows) {
    const progress = map.get(row.taskId) || { completed: 0, total: 0 };
    progress.total += row._count._all;
    if (row.isCompleted) progress.completed += row._count._all;
    map.set(row.taskId, progress);
  }
  return map;
};

module.exports = { getSubtaskProgressMap };
