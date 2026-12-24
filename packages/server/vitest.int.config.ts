import { defineConfig } from "vitest/config";

// Integration tests: run against a real Postgres (migrated) and Redis, configured through the
// usual DATABASE_URL / REDIS_HOST / REDIS_PORT environment variables. Files run one at a time
// because they share one database; tests inside a file may still fire concurrent requests.
export default defineConfig({
    test: {
        environment: "node",
        include: ["src/**/*.int.test.ts"],
        fileParallelism: false,
        testTimeout: 30_000,
        hookTimeout: 30_000,
        globals: false,
    },
});
