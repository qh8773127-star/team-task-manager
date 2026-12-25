import test from "node:test";
import assert from "node:assert/strict";
import { normalizeArrayResponse } from "./responseUtils.js";

test("normalizes dashboard list response shapes", () => {
  assert.deepEqual(normalizeArrayResponse(["team"]), ["team"]);
  assert.deepEqual(normalizeArrayResponse({ items: ["member"] }), ["member"]);
  assert.deepEqual(normalizeArrayResponse({ teams: ["team"] }), ["team"]);
  assert.deepEqual(normalizeArrayResponse({ tasks: ["task"] }), ["task"]);
  assert.deepEqual(normalizeArrayResponse({ error: "HTML fallback" }), []);
  assert.deepEqual(normalizeArrayResponse(null), []);
});
