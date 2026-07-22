import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "node",
        include: ["src/**/*.test.ts"],
        // Security-regression tests exercise routers directly with mocked repositories/services —
        // no real database or Redis connection is required or should be attempted.
        globals: false,
    },
});
