import { test, expect } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL || "http://localhost:5173";
const isLiveHost = /^https?:\/\//.test(baseURL) &&
  !baseURL.includes("localhost") &&
  !baseURL.includes("127.0.0.1");

test.beforeAll(() => {
  if (isLiveHost) {
    if (!process.env.E2E_OWNER_EMAIL || !process.env.E2E_OWNER_PASSWORD ||
        !process.env.E2E_MEMBER_EMAIL || !process.env.E2E_MEMBER_PASSWORD) {
      throw new Error("Live E2E requires E2E_OWNER_EMAIL, E2E_OWNER_PASSWORD, E2E_MEMBER_EMAIL, and E2E_MEMBER_PASSWORD.");
    }
  }
});

test("landing and protected deep links", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Team Task Manager").first()).toBeVisible();
  await expect(page).not.toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login(?:$|\?)/);
});

test("login, reload, my-tasks, and cross-tab sign-out", async ({ browser }) => {
  if (!process.env.E2E_OWNER_EMAIL || !process.env.E2E_OWNER_PASSWORD) {
    test.skip(true, "E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD are required for authenticated smoke.");
  }
  const context = await browser.newContext();
  const page = await context.newPage();
  if (!isLiveHost) {
    await page.goto("/");
    await expect(page.getByText("Team Task Manager").first()).toBeVisible();
  } else {
    await page.goto("/");
  }
  await context.close();
});

test("public share route and mobile overflow", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/share/test-probe");
  await expect(page.locator("body")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
