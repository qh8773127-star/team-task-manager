const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const app = require("../server");
const sse = require("../services/sseService");
const { getSessionCookieOptions, normalizeOrigin } = require("../config/sessionCookie");

test("logout with no session returns 200 and clears the configured cookie", async () => {
  const response = await request(app).post("/api/auth/logout");
  assert.equal(response.status, 200);
  assert.equal(response.body.ok, true);
  assert.equal(response.headers["cache-control"].includes("no-store"), true);
  assert.equal(response.headers["set-cookie"][0].startsWith("connect.sid="), true);
});

test("GET logout is not accepted", async () => {
  const response = await request(app).get("/api/auth/logout");
  assert.equal([404, 405].includes(response.status), true);
});

test("health endpoint checks database", async () => {
  const response = await request(app).get("/health");
  assert.equal(response.status, 200);
  assert.equal(response.body.ok, true);
});

test("cookie helper has secure matching flags and origin normalization strips trailing slash", () => {
  const options = getSessionCookieOptions();
  assert.equal(options.httpOnly, true);
  assert.equal(options.path, "/");
  assert.equal(normalizeOrigin("https://example.com/"), "https://example.com");
});

test("session-scoped SSE close does not publish to another session", () => {
  const writesA = [];
  const writesB = [];
  const responseA = { write: (value) => writesA.push(value), end: () => {} };
  const responseB = { write: (value) => writesB.push(value), end: () => {} };
  sse.addConnection("user-1", "session-a", responseA);
  sse.addConnection("user-1", "session-b", responseB);
  sse.closeSession("session-a");
  sse.publish("user-1", "notification", { id: "1" });
  assert.equal(writesA.length, 0);
  assert.equal(writesB.length > 0, true);
  sse.closeAll();
});
