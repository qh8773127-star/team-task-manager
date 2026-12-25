import { defineConfig } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL || "http://localhost:5173";

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: process.env.E2E_BASE_URL ? undefined : [
    {
      command: "npm run dev",
      cwd: "../backend",
      url: "http://127.0.0.1:5000/api/health",
      reuseExistingServer: true,
      env: {
        NODE_ENV: "development",
        PORT: "5000",
      },
    },
    {
      command: "npm run dev -- --host 127.0.0.1",
      cwd: "../frontend",
      url: baseURL,
      reuseExistingServer: true,
    },
  ],
});
