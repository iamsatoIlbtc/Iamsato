import { defineConfig } from "@playwright/test";

const port = 3101;

/** Smoke tests against a production build, signed out. Run with: npm run e2e */
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    // Optional: use a browser you already have instead of the one Playwright downloads.
    launchOptions: process.env.PW_CHROMIUM
      ? { executablePath: process.env.PW_CHROMIUM }
      : {},
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 375, height: 800 } } },
  ],
  webServer: {
    command: `npx next build && npx next start --port ${port}`,
    port,
    timeout: 240_000,
    reuseExistingServer: !process.env.CI,
  },
});
