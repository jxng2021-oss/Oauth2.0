import { defineConfig } from "vitest/config";

// Coverage gate (job "2.1 Server tests"): the build fails if any metric drops below 80%.
const COVERAGE_FLOOR = { lines: 80, statements: 80, branches: 80, functions: 80 };

export default defineConfig({
    test: {
        environment: "node",
        // Security-regression tests exercise routers directly with mocked repositories/services —
        // no real database or Redis connection is required or should be attempted.
        globals: false,
        // Two suites, reported separately, from one run (one install, one coverage report):
        //   security: regression tests pinned to a finding/ticket (src/**/__tests__/*.test.ts)
        //   unit:     plain unit tests (src/**/*.unit.test.ts)
        // Integration tests (*.int.test.ts) need real Postgres + Redis and run through
        // vitest.int.config.ts instead (npm run test:int).
        projects: [
            {
                extends: true,
                test: {
                    name: "security",
                    include: ["src/**/__tests__/**/*.test.ts"],
                    exclude: ["**/node_modules/**", "src/**/*.int.test.ts", "src/**/*.unit.test.ts"],
                },
            },
            {
                extends: true,
                test: {
                    name: "unit",
                    include: ["src/**/*.unit.test.ts"],
                    passWithNoTests: true,
                },
            },
        ],
        coverage: {
            provider: "v8",
            include: ["src/**/*.ts"],
            exclude: [
                "src/**/__tests__/**",
                "src/**/*.test.ts",
                "src/__integration__/**",
                "src/generated/**",
                "src/types/**",
            ],
            reporter: ["text-summary", "json-summary", "lcov"],
            reportsDirectory: "coverage",
            thresholds: COVERAGE_FLOOR,
        },
    },
});
