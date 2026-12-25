const test = require("node:test");
const assert = require("node:assert/strict");
const { getTimezoneTodayYMD, classifyMyTask } = require("../utils/myTasksDate");

test("timezone today helper handles Karachi midnight rollover", () => {
  const instant = new Date("2026-12-25T20:00:00.000Z");
  assert.equal(getTimezoneTodayYMD("Asia/Karachi", instant), "2026-12-26");
  assert.equal(getTimezoneTodayYMD("UTC", instant), "2026-12-25");
});

test("invalid timezone safely falls back to UTC", () => {
  assert.equal(getTimezoneTodayYMD("Mars/Base", new Date("2026-12-25T20:00:00Z")), "2026-12-25");
});

test("my task bucketing is mutually exclusive", () => {
  const today = "2026-12-25";
  const cases = [
    ["DONE", "2026-12-20", "completed", true],
    ["DONE", "2026-12-20", null, false],
    ["IN_REVIEW", "2026-12-24", "inReview", false],
    ["IN_PROGRESS", "2026-12-24", "overdue", false],
    ["IN_PROGRESS", "2026-12-25", "dueToday", false],
    ["IN_PROGRESS", "2026-12-26", "upcoming", false],
    ["TODO", null, "noDueDate", false],
  ];
  for (const [status, due, expected, includeCompleted] of cases) {
    const dueDate = due ? new Date(`${due}T00:00:00.000Z`) : null;
    assert.equal(classifyMyTask({ status, dueDate, todayYMD: today, includeCompleted }), expected);
  }
});

test("IN_REVIEW validation is accepted by task schemas", () => {
  const { taskSchema, taskUpdateSchema } = require("../validations/taskValidation");
  assert.equal(taskSchema.safeParse({
    title: "Review task",
    team_id: "00000000-0000-4000-8000-000000000001",
    status: "IN_REVIEW",
  }).success, true);
  assert.equal(taskUpdateSchema.safeParse({ status: "IN_REVIEW" }).success, true);
});
