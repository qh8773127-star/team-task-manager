const getTimezoneTodayYMD = (timeZone = "UTC", now = new Date()) => {
  let zone = "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(now);
    zone = timeZone;
  } catch {}
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};

const taskDueYMD = (dueDate) => {
  if (!dueDate) return null;
  return dueDate.toISOString().slice(0, 10);
};

const classifyMyTask = ({ status, dueDate, todayYMD, includeCompleted = false }) => {
  if (status === "DONE") {
    return includeCompleted ? "completed" : null;
  }
  const dueYMD = taskDueYMD(dueDate);
  if (status === "IN_REVIEW") return "inReview";
  if (dueYMD && dueYMD < todayYMD) return "overdue";
  if (dueYMD === todayYMD) return "dueToday";
  if (dueYMD && dueYMD > todayYMD) return "upcoming";
  return "noDueDate";
};

module.exports = { getTimezoneTodayYMD, taskDueYMD, classifyMyTask };
