import { defineConfig, devices } from "@playwright/test";

// Browser E2E (job "4.1 Playwright") against the stack in compose.yml, which must already be up.
export default defineConfig({
    testDir: "tests",
    fullyParallel: false, // one shared stack and rate-limit budget; tests are independent but serial
    workers: 1,
    retries: process.env.CI ? 1 : 0,
    timeout: 60_000,
    expect: { timeout: 15_000 },
    reporter: [
        ["list"],
        ["junit", { outputFile: "reports/e2e.xml" }],
        ["html", { outputFolder: "playwright-report", open: "never" }],
    ],
    use: {
        ...devices["Desktop Chrome"],
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
        video: "retain-on-failure",
    },
});
